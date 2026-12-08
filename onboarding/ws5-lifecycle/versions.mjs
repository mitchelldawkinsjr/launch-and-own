// WS5 — version pinning and safe update approvals.
//
// Version pinning: what the owner approved is not only a manifest — it is
// the manifest interpreted by a specific catalogue, manifest schema, engine
// and provider adapter set, moving between two exact artifact digests. The
// execution pin derives that whole context from the presented manifest and
// the live registry, is recorded once when the execution starts, and is
// re-derived before any further dispatch: if the catalogue, the engine or an
// adapter changed under an in-flight execution, the run stops honestly
// (`version_drift`) instead of finishing with different code than the owner
// approved.
//
// Safe update approvals: an update is a destructive overwrite of resources
// the customer owns. It is only safe on top of the state the receipts
// actually verified:
//   - `assertBaseVerifiedLive` — the base approval must belong to a job the
//     engine verified `live`, not one that merely finished dispatching;
//   - `assertBaseUndrifted` — the live read-back of every resource the
//     update touches must still match the terminal receipt of the verified
//     base. Anything the customer changed since (a new commit, a moved
//     resource) refuses the update (`base_drifted`) and asks for a fresh
//     review built on the current state — never a silent overwrite.
//
// Both gates run at review AND at authorization: the world may drift
// between the two.

import {
  ADAPTER_VERSION,
  MANIFEST_VERSION,
  deepFreeze,
  digestOf,
  getService,
  invokeAdapter,
  isDigest,
  manifestDigest,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import { adapterContext } from '../ws4-orchestration/dispatch.mjs';
import { buildUpdatePlan } from '../../src/ws2-provisioning/updates.mjs';
import { ENGINE_VERSION } from '../ws4-orchestration/engine.mjs';
import { PROVIDER_IDS } from '../ws4-orchestration/providers.mjs';
import { fail } from '../ws4-orchestration/errors.mjs';

export const PIN_VERSION = 1;
export const PIN_KIND = 'launch-and-own-execution-pin';

const PIN_KEYS = Object.freeze([
  'v', 'kind', 'service', 'decision', 'manifestDigest', 'manifestVersion',
  'catalogueVersion', 'engineVersion', 'adapterVersion', 'artifactDigest',
  'baseArtifactDigest', 'baseRevision', 'providers', 'pinDigest'
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function artifactDigestOf(manifest) {
  return manifest.artifact.digest ?? digestOf(manifest.artifact);
}

// The exact execution context one owner decision binds. Pure: derived from
// the presented manifest and the live registry, never from stored state.
export function executionPin({ manifest, registry } = {}) {
  const normalized = validateManifest(manifest);
  if (!registry || typeof registry.adapterFor !== 'function') {
    fail('invalid_pin', 'An execution pin is derived against a provider registry');
  }
  const providers = {};
  for (const provider of PROVIDER_IDS) {
    let adapter = null;
    try {
      adapter = registry.adapterFor(provider);
    } catch {
      adapter = null;
    }
    providers[provider] = deepFreeze({
      wired: adapter !== null,
      adapterId: adapter?.id ?? null,
      adapterVersion: adapter?.v ?? null
    });
  }
  const payload = deepFreeze({
    v: PIN_VERSION,
    kind: PIN_KIND,
    service: normalized.service,
    decision: normalized.kind,
    manifestDigest: manifestDigest(normalized),
    manifestVersion: MANIFEST_VERSION,
    catalogueVersion: getService(normalized.service).v,
    engineVersion: ENGINE_VERSION,
    adapterVersion: ADAPTER_VERSION,
    artifactDigest: artifactDigestOf(normalized),
    baseArtifactDigest: normalized.base?.artifactDigest ?? null,
    baseRevision: normalized.base?.revision ?? null,
    providers: deepFreeze(providers)
  });
  return deepFreeze({ ...payload, pinDigest: digestOf(payload) });
}

export function validateExecutionPin(pin) {
  if (!exactKeys(pin, PIN_KEYS)) {
    fail('invalid_pin', 'An execution pin has unexpected or missing fields');
  }
  if (pin.v !== PIN_VERSION || pin.kind !== PIN_KIND) {
    fail('invalid_pin', 'Unsupported execution pin version or kind');
  }
  if (!isDigest(pin.manifestDigest) || !isDigest(pin.artifactDigest)) {
    fail('invalid_pin', 'An execution pin binds the manifest and artifact digests');
  }
  const { pinDigest, ...envelope } = pin;
  if (!isDigest(pinDigest) || digestOf(envelope) !== pinDigest) {
    fail('invalid_pin', 'The execution pin digest does not match its contents');
  }
  return deepFreeze(pin);
}

// One immutable pin per execution, recorded when the approval is consumed.
export function createVersionLedger() {
  const pins = new Map(); // executionId -> pin

  function record({ executionId, pin }) {
    if (typeof executionId !== 'string' || !/^[a-f0-9]{32}$/.test(executionId)) {
      fail('invalid_pin_ledger', 'A pin is recorded against a 32-hex execution id');
    }
    const normalized = validateExecutionPin(pin);
    if (pins.has(executionId)) {
      fail('pin_already_recorded', 'Execution ' + executionId + ' already has its pin');
    }
    pins.set(executionId, normalized);
    return normalized;
  }

  // Re-derive the pin from the world as it is now and prove it is the one
  // the execution started under.
  function assertCurrent({ executionId, manifest, registry }) {
    const recorded = pins.get(executionId);
    if (!recorded) {
      fail('pin_missing', 'No execution pin is recorded for ' + executionId);
    }
    const derived = executionPin({ manifest, registry });
    if (derived.pinDigest !== recorded.pinDigest) {
      const drifted = [];
      for (const field of ['manifestDigest', 'manifestVersion', 'catalogueVersion',
        'engineVersion', 'adapterVersion', 'artifactDigest', 'baseArtifactDigest', 'baseRevision']) {
        if (derived[field] !== recorded[field]) drifted.push(field);
      }
      for (const provider of Object.keys(recorded.providers)) {
        if (derived.providers[provider].adapterId !== recorded.providers[provider].adapterId ||
            derived.providers[provider].adapterVersion !== recorded.providers[provider].adapterVersion) {
          drifted.push('providers.' + provider);
        }
      }
      fail('version_drift',
        'The engine, catalogue or an adapter changed since this execution was approved',
        { executionId, drifted: Object.freeze(drifted.sort()) });
    }
    return deepFreeze({ executionId, pinDigest: derived.pinDigest });
  }

  return deepFreeze({ v: PIN_VERSION, record, assertCurrent, pinFor: executionId => pins.get(executionId) ?? null });
}

// ---------------------------------------------------------- safe update gates

// The base of an update must be a service the engine actually verified
// `live` — not one that merely dispatched. The verified job's checkpoint is
// the only durable record that the read-back matched the approved run.
export function assertBaseVerifiedLive({ store, baseManifest, baseApproval } = {}) {
  if (!store || typeof store.jobForApproval !== 'function') {
    fail('invalid_update_gate', 'A safe update gate reads the job store');
  }
  const base = validateManifest(baseManifest);
  if (!isPlainObject(baseApproval) || !isDigest(baseApproval.approvalDigest)) {
    fail('invalid_update_gate', 'A safe update gate needs the base approval');
  }
  const job = store.jobForApproval(baseApproval.approvalDigest);
  if (!job || job.manifestDigest !== manifestDigest(base)) {
    fail('base_not_verified',
      'No verified job owns the base approval this update builds on',
      { baseApprovalDigest: baseApproval.approvalDigest });
  }
  if (job.phase !== 'live' || job.executionId === null) {
    fail('base_not_verified',
      'The base service was not verified live (phase ' + job.phase + '); verify it before updating',
      { phase: job.phase });
  }
  return deepFreeze({ baseJobId: job.jobId, verifiedAtPhase: 'live' });
}

// The live read-back of every resource an update touches must still match
// the terminal receipt of the verified base. A customer's change since
// verification — a new commit, a replaced resource — refuses the update
// instead of being overwritten.
export async function assertBaseUndrifted({
  baseManifest, baseApproval, receipts, registry, resourceKeys
} = {}) {
  const base = validateManifest(baseManifest);
  if (base.kind === 'uninstall') {
    fail('invalid_update_gate', 'An update cannot build on an uninstall');
  }
  if (!Array.isArray(resourceKeys) || !resourceKeys.length) {
    fail('invalid_update_gate', 'A drift check names the resources it guards');
  }
  const service = getService(base.service);
  const checked = [];
  for (const key of resourceKeys) {
    const descriptor = service.resources.find(resource => resource.key === key);
    if (!descriptor) fail('unknown_resource', 'Unknown resource ' + String(key));
    const receipt = receipts.findLast(item => item.resourceKey === key &&
      ['applied', 'reused'].includes(item.outcome));
    if (!receipt) {
      fail('base_receipt_missing',
        'The verified base has no receipt for ' + key + '; re-provision before updating',
        { resourceKey: key });
    }
    const adapter = registry.adapterFor(descriptor.provider);
    const context = adapterContext({ manifest: base, approval: baseApproval, resourceKey: key });
    const observation = await invokeAdapter(adapter, {
      method: 'observe', context, manifest: base, approval: baseApproval
    });
    if (observation.error) {
      fail('base_observation_inconclusive',
        'The live state of ' + key + ' could not be observed; update is refused, not guessed',
        { resourceKey: key, code: observation.error.code ?? 'observe_failed' });
    }
    if (!observation.found) {
      fail('base_drifted',
        'The live state of ' + key + ' no longer holds the resource the verified run recorded',
        { resourceKey: key, reasonCode: 'absent' });
    }
    if (!observation.provider || observation.provider.resourceId !== receipt.provider.resourceId) {
      fail('base_drifted',
        'The live identity of ' + key + ' differs from the verified run\'s receipt',
        { resourceKey: key, reasonCode: 'identity_drift' });
    }
    if (!observation.output || observation.output.digest !== receipt.output.digest ||
        (receipt.output.revision !== null &&
          observation.output.revision !== receipt.output.revision)) {
      fail('base_drifted',
        key + ' changed after the verified run; review a fresh update built on the current state',
        { resourceKey: key, reasonCode: 'modified_after_verify' });
    }
    checked.push(deepFreeze({
      resourceKey: key, receiptId: receipt.receiptId,
      providerResourceId: observation.provider.resourceId
    }));
  }
  return deepFreeze({ checked });
}

// The resources an update manifest touches: its changed and added keys.
export function updateTouches({ currentManifest, nextManifest } = {}) {
  const plan = buildUpdatePlan({ currentManifest, nextManifest });
  return Object.freeze([...plan.changed, ...plan.added].sort());
}
