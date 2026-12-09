// WS12 update, revoke and uninstall paths.
//
// This module decides what the owner may be offered — it never performs a
// provider write and never records an approval. Every path is a descriptor
// with the exact shared lifecycle call the wiring stream will make, the gates
// that call enforces, and an honest refusal when the path is not available.
//
// The precedence is deliberate and independent of the UI:
//
//   removed                 nothing to change
//   no verified live base   update/uninstall would overwrite or delete
//                           unverified state; verify or recover first
//   an open attempt         one change at a time; continue the open job
//   not wired               the shared controller does not expose this path
//   available
//
// Revoking provider access is separate from uninstalling: it deletes no
// resource, but it also removes Launch & Own's ability to verify or manage
// every service in that account until the owner reconnects.

import { deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { uninstallRiskFor } from './catalog.mjs';
import { fail } from './errors.mjs';
import {
  PATH_KIND,
  PATH_VERSION,
  RECORD_KIND,
  RECORD_VERSION,
  mergePaths
} from './model.mjs';

export const PATH_KINDS = Object.freeze(['update', 'uninstall', 'revoke']);

export const REVOCABLE_PROVIDERS = Object.freeze(['github', 'cloudflare']);

/**
 * Normalize the signed-in owner's provider connections for the revocation
 * path. Revocation is about the OAuth grant the owner holds now, not about
 * which providers a lifecycle resource list happens to mention: a launch-only
 * verified foundation records no resources but the owner still has grants.
 *
 * `null` means the caller did not supply the session's connections, which is
 * reported honestly instead of being read as "nothing is connected".
 */
const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

export function normalizeProviderConnections(value) {
  if (value === undefined || value === null) return null;
  const found = new Set();
  const add = provider => {
    if (REVOCABLE_PROVIDERS.includes(provider)) found.add(provider);
  };
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === 'string') add(entry);
      else if (entry && typeof entry === 'object' && entry.connected === true) add(entry.provider);
    }
  } else if (isPlainObject(value)) {
    // The WS6 capability snapshot shape: { github: { connected: true }, … }.
    for (const provider of REVOCABLE_PROVIDERS) {
      const entry = value[provider];
      if (entry === true || (entry && typeof entry === 'object' && entry.connected === true)) {
        add(provider);
      }
    }
  } else {
    fail('invalid_provider_connections',
      'Provider connections must be the signed-in owner\'s provider list');
  }
  return Object.freeze([...found].sort());
}

const GATES = Object.freeze({
  owner_review: Object.freeze({
    id: 'owner_review',
    label: 'A fresh review and your explicit decision',
    enforcedBy: 'ws5.reviewJob'
  }),
  verified_live_base: Object.freeze({
    id: 'verified_live_base',
    label: 'A base the engine verified live for this site',
    enforcedBy: 'ws5.assertBaseVerifiedLive'
  }),
  undrifted_base: Object.freeze({
    id: 'undrifted_base',
    label: 'Every touched resource still matches what was verified',
    enforcedBy: 'ws5.assertBaseUndrifted'
  }),
  execution_pin: Object.freeze({
    id: 'execution_pin',
    label: 'The approved run is pinned to this catalogue and adapter set',
    enforcedBy: 'ws5.executionPin'
  }),
  data_disposition: Object.freeze({
    id: 'data_disposition',
    label: 'The review lists what is deleted, retained or left to you',
    enforcedBy: 'ws2.uninstallContract'
  }),
  data_export: Object.freeze({
    id: 'data_export_or_acknowledgement',
    label: 'Export the data first, or acknowledge its deletion',
    enforcedBy: 'ws5.assertDataDisposalSafe'
  }),
  provider_consent: Object.freeze({
    id: 'provider_consent',
    label: 'You choose to disconnect the provider authorization',
    enforcedBy: 'provider OAuth revocation'
  })
});

function path(kind, {
  available, code = null, message = null, label, href, method = null,
  gates = [], note = null, destructive = false, dataAtRisk = [], providers = []
} = {}) {
  return deepFreeze({
    v: PATH_VERSION,
    kind: PATH_KIND,
    action: kind,
    available: available === true,
    code: available === true ? null : code,
    message: available === true ? null : message,
    label,
    href,
    method,
    gates: Object.freeze(gates.map(gate => deepFreeze({ ...gate }))),
    note,
    destructive: destructive === true,
    dataAtRisk: Object.freeze([...dataAtRisk]),
    providers: Object.freeze([...providers])
  });
}

function unavailable(kind, code, message, extra = {}) {
  return path(kind, { available: false, code, message, ...extra });
}

function assertRecordShape(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    fail('invalid_service_record', 'An installed-service record is required');
  }
  if (record.v !== RECORD_VERSION || record.kind !== RECORD_KIND) {
    fail('invalid_service_record', 'The record was not produced by the operational inventory');
  }
  if (typeof record.status !== 'string' || !record.service) {
    fail('invalid_service_record', 'The record has no service or status');
  }
}

function liveBaseOf(record) {
  return record.liveJobId ?? record.evidence?.liveJobId ?? null;
}

function activityOf(record) {
  return record.activity && typeof record.activity === 'object' ? record.activity : null;
}

function challengeFor(record, kind) {
  const activity = activityOf(record);
  if (!activity) return null;
  if (activity.failed) return ['resolve_failed_run_first',
    'The last change stopped before finishing. Resolve that run first.'];
  if (activity.pendingVerification) return ['verify_current_run_first',
    'The last change is applied but not verified live yet. Finish verification first.'];
  if (activity.busy) return [kind === 'uninstall' ? 'activation_in_progress' : 'service_busy',
    'A change is already open for this service. Continue it instead of starting another.'];
  return null;
}

/**
 * Compute the three owner paths for one installed service.
 *
 * @param {object} input
 * @param {object} input.record an inventory record
 * @param {object|null} [input.controller] the wiring's shared lifecycle
 *   controller; only its capability surface is inspected here
 * @param {string[]|null} [input.providerConnections] the signed-in owner's
 *   current provider connections (the same input the server-side revoke
 *   action uses); `null`/omitted means the session did not supply them
 * @param {object} [input.paths] the paths the wiring stream binds
 */
export function servicePaths({
  record, controller = null, paths, providerConnections = null
} = {}) {
  assertRecordShape(record);
  const bound = mergePaths(paths);
  const risk = record.uninstall ?? uninstallRiskFor(record.service);
  const supports = Object.freeze({
    update: typeof controller?.beginUpdate === 'function',
    uninstall: typeof controller?.beginUninstall === 'function',
    revoke: typeof controller?.revokeAccess === 'function'
  });
  const base = liveBaseOf(record);
  const activity = activityOf(record);
  // The refusal code names the action the owner is blocked from starting, so a
  // busy update reads `service_busy` while a busy removal reads
  // `activation_in_progress`. The underlying reason is the same open attempt.
  const updateChallenge = challengeFor(record, 'update');
  const uninstallChallenge = challengeFor(record, 'uninstall');
  const updateGates = [GATES.owner_review, GATES.verified_live_base,
    GATES.undrifted_base, GATES.execution_pin];

  let update;
  if (record.status === 'removed') {
    update = unavailable('update', 'service_removed',
      'This service was removed from the site. Add it again before updating it.',
      { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
  } else if (!base) {
    if (updateChallenge) {
      update = unavailable('update', updateChallenge[0], updateChallenge[1],
        { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
    } else if (record.evidence?.source === 'verified_launch' && !record.jobId) {
      update = unavailable('update', 'no_lifecycle_job',
        'This site was recorded as a verified launch by the launch flow; that flow owns its updates.',
        { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
    } else {
      update = unavailable('update', 'update_requires_verified_live',
        'An update only builds on a run that finished verified live. Verify this service first.',
        { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
    }
  } else if (updateChallenge) {
    update = unavailable('update', updateChallenge[0], updateChallenge[1],
      { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
  } else if (activity?.expired) {
    update = unavailable('update', 'job_expired',
      'The last run expired before it finished. Start a fresh review.',
      { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
  } else if (!supports.update) {
    update = unavailable('update', 'update_path_not_wired',
      'This service has no update path wired in this build. Nothing was changed.',
      { label: 'Review an update', href: bound.update, method: 'reviewJob', gates: updateGates });
  } else {
    update = path('update', {
      available: true,
      label: 'Review an update',
      href: bound.update,
      method: 'beginUpdate',
      gates: updateGates,
      note: 'You will see the exact reviewed change before anything is written.'
    });
  }

  const uninstallGates = [GATES.owner_review, GATES.verified_live_base, GATES.data_disposition,
    ...(risk.destructive ? [GATES.data_export] : [])];
  let uninstall;
  if (record.status === 'removed') {
    uninstall = unavailable('uninstall', 'service_removed',
      'This service is already removed from the site.',
      {
        label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
        gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
      });
  } else if (!base) {
    if (record.evidence?.source === 'verified_launch' && !record.jobId) {
      uninstall = unavailable('uninstall', 'no_lifecycle_job',
        'This site was recorded as a verified launch by the launch flow; there is no provisioning job here to remove.',
        {
          label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
          gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
        });
    } else if (uninstallChallenge) {
      uninstall = unavailable('uninstall', uninstallChallenge[0], uninstallChallenge[1],
        {
          label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
          gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
        });
    } else {
      uninstall = unavailable('uninstall', 'uninstall_requires_verified_live',
        'Removal deletes only what a verified live run created. Verify this service first.',
        {
          label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
          gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
        });
    }
  } else if (uninstallChallenge) {
    const [code, message] = uninstallChallenge;
    uninstall = unavailable('uninstall', code, message,
      {
        label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
        gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
      });
  } else if (activity?.expired) {
    uninstall = unavailable('uninstall', 'job_expired',
      'The last run expired before it finished. Start a fresh review.',
      {
        label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
        gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
      });
  } else if (!supports.uninstall) {
    uninstall = unavailable('uninstall', 'uninstall_path_not_wired',
      'This service has no removal path wired in this build. Nothing was deleted.',
      {
        label: 'Review removal', href: bound.uninstall, method: 'beginUninstall',
        gates: uninstallGates, destructive: risk.destructive, dataAtRisk: risk.dataAtRisk
      });
  } else {
    uninstall = path('uninstall', {
      available: true,
      label: 'Review removal',
      href: bound.uninstall,
      method: 'beginUninstall',
      gates: uninstallGates,
      destructive: risk.destructive,
      dataAtRisk: risk.dataAtRisk,
      note: risk.destructive
        ? 'The review names the customer data an uninstall would delete and offers an export first.'
        : 'The review lists what is deleted, what is retained and what stays for you to remove.'
    });
  }

  // Revocation availability comes from the signed-in owner's provider
  // connections — the same input the server-side action validates — not from
  // the resources a lifecycle run recorded. A launch-only verified foundation
  // has an empty resource list by design but still has live OAuth grants.
  const connections = normalizeProviderConnections(providerConnections);
  const revokeGates = [GATES.provider_consent];
  let revoke;
  if (!supports.revoke) {
    revoke = unavailable('revoke', 'revoke_path_not_wired',
      'Provider access cannot be disconnected from this build.',
      { label: 'Disconnect provider access', href: bound.revoke, gates: revokeGates });
  } else if (connections === null) {
    revoke = unavailable('revoke', 'provider_connections_unavailable',
      'Sign in again so this page can read your provider connections before disconnecting them.',
      { label: 'Disconnect provider access', href: bound.revoke, gates: revokeGates });
  } else if (connections.length === 0) {
    revoke = unavailable('revoke', 'no_provider_connection',
      'You have no connected provider account to disconnect.',
      { label: 'Disconnect provider access', href: bound.revoke, gates: revokeGates });
  } else {
    revoke = path('revoke', {
      available: true,
      label: 'Disconnect provider access',
      href: bound.revoke,
      gates: revokeGates,
      providers: connections,
      note: 'This deletes nothing, but it disconnects every service in this account until you reconnect.'
    });
  }

  const continueAction = activity?.jobId
    ? deepFreeze({
      v: PATH_VERSION,
      kind: PATH_KIND,
      action: 'continue',
      available: true,
      code: null,
      message: null,
      label: activity.failed
        ? 'Decide what happens next'
        : activity.pendingVerification
          ? 'Finish verification'
          : 'Continue this change',
      href: bound.job(activity.jobId),
      method: null,
      gates: Object.freeze([]),
      note: null,
      destructive: false,
      dataAtRisk: Object.freeze([])
    })
    : null;

  return deepFreeze({
    v: PATH_VERSION,
    kind: 'launch-and-own-service-action-paths',
    service: record.service,
    siteId: record.siteId,
    status: record.status,
    supports,
    update,
    uninstall,
    revoke,
    continue: continueAction
  });
}
