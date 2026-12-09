// Update and uninstall contracts.
//
// Update is not a git revert and uninstall is not "delete everything". An update
// must name the manifest and artifact it builds on, may not silently change a
// resource identity, and is limited to the resource set the catalogue allows.
// Uninstall runs in reverse dependency order, keeps owner code and history by
// default, refuses to destroy private data without an explicit acknowledgement,
// and never reads or removes a central credential.

import { canonicalJson, digestOf, deepFreeze } from './canonical.mjs';
import { fail } from './errors.mjs';
import { sameFence, resourceIdentity, assertIdentityStable, validateFence } from './identity.mjs';
import { validateManifest } from './manifest.mjs';
import { getService } from './services.mjs';
import { buildResourceGraph, reverseOrder, transitiveDependencies } from './graph.mjs';
import { verifyReceiptChain } from './receipts.mjs';
import { verifyApproval } from './approval.mjs';

export const UPDATE_VERSION = 1;

function artifactDigestOf(manifest) {
  return manifest.artifact.digest ?? digestOf(manifest.artifact);
}

function descriptorOf(service, key) {
  const descriptor = service.resources.find(resource => resource.key === key);
  if (!descriptor) fail('unknown_resource', 'Unknown resource ' + key);
  return descriptor;
}

function paramsOf(manifest, key) {
  return manifest.resources.find(resource => resource.key === key)?.params ?? null;
}

function sameJson(a, b) {
  return canonicalJson(a) === canonicalJson(b);
}

export function buildUpdatePlan({ currentManifest, nextManifest, currentApproval, approval } = {}) {
  const current = validateManifest(currentManifest);
  const next = validateManifest(nextManifest);
  if (current.kind === 'uninstall') fail('invalid_update_base', 'An uninstalled service cannot be updated');
  if (next.kind !== 'update') fail('invalid_update', 'A next manifest must have kind=update');
  if (current.service !== next.service) fail('invalid_update', 'An update cannot change service');
  if (!sameFence(current.fence, next.fence)) fail('fence_mismatch', 'An update cannot change the tenant fence');
  if (!next.base) fail('invalid_update', 'An update needs a base');
  if (next.base.manifestDigest !== digestOf(current)) {
    fail('stale_base', 'The update base manifest is not the current manifest');
  }
  if (next.base.artifactDigest !== artifactDigestOf(current)) {
    fail('stale_base', 'The update base artifact is not the current artifact');
  }
  if (currentApproval) {
    if (currentApproval.approvalDigest !== next.base.approvalDigest ||
        currentApproval.manifestDigest !== next.base.manifestDigest) {
      fail('base_changed', 'The update base approval no longer matches the current manifest');
    }
  }

  const service = getService(current.service);
  const graph = buildResourceGraph(next);
  const currentKeys = new Set(current.resources.map(entry => entry.key));
  const nextKeys = new Set(next.resources.map(entry => entry.key));

  for (const key of currentKeys) {
    if (!nextKeys.has(key)) {
      fail('resource_removal_requires_uninstall',
        'An update cannot remove resource ' + key + '; use uninstall');
    }
  }
  const added = [];
  for (const key of nextKeys) {
    if (!currentKeys.has(key)) {
      const descriptor = descriptorOf(service, key);
      if (!descriptor.optional) {
        fail('resource_added_requires_new_service',
          'Resource ' + key + ' is not optional and cannot be added by an update');
      }
      added.push(key);
    }
  }
  added.sort();

  const changed = [];
  for (const key of nextKeys) {
    if (added.includes(key)) continue;
    const descriptor = descriptorOf(service, key);
    if (descriptor.manual) continue;
    if (!sameJson(paramsOf(current, key), paramsOf(next, key))) changed.push(key);
  }
  changed.sort();

  // Every retained resource must stay the same logical resource. A changed
  // identity param (a hostname, branch or owner) is a replacement, not an
  // in-place attach: planning it as an update would leave the original provider
  // object outside the new manifest and outside uninstall scope.
  for (const key of nextKeys) {
    if (added.includes(key)) continue;
    const descriptor = descriptorOf(service, key);
    if (descriptor.manual) continue;
    const currentEntry = current.resources.find(resource => resource.key === key);
    const nextEntry = next.resources.find(resource => resource.key === key);
    const previousIdentity = resourceIdentity({
      fence: current.fence,
      serviceId: current.service,
      descriptor,
      params: currentEntry.params
    });
    const proposedIdentity = resourceIdentity({
      fence: next.fence,
      serviceId: next.service,
      descriptor,
      params: nextEntry.params
    });
    try {
      assertIdentityStable(previousIdentity, proposedIdentity);
    } catch (error) {
      fail('identity_changed',
        'Resource ' + key + ' changes identity; plan an explicitly approved replacement instead of an update',
        { resourceKey: key, field: error.details?.field ?? null });
    }
  }

  const fileDescriptors = service.resources.filter(resource => resource.kind === 'github-files');
  const fileChanged = fileDescriptors.some(descriptor => changed.includes(descriptor.key));
  const artifactChanged = artifactDigestOf(current) !== artifactDigestOf(next);
  if (fileDescriptors.length && artifactChanged !== fileChanged) {
    fail('artifact_scope_mismatch',
      'The artifact digest and the file resources must change together');
  }
  if (!changed.length && !added.length && !artifactChanged) {
    fail('no_change', 'The update manifest is identical to the current manifest');
  }

  if (approval) {
    if (approval.decision !== 'update') fail('decision_mismatch', 'The approval is not for an update');
    if (approval.manifestDigest !== digestOf(next)) fail('approval_mismatch', 'The approval is for another update');
  }

  const order = graph.order.filter(key => changed.includes(key) || added.includes(key));
  const resources = order.map(key => {
    const descriptor = descriptorOf(service, key);
    return deepFreeze({
      resourceKey: key,
      change: added.includes(key) ? 'create' : 'update',
      operation: descriptor.operations.apply,
      dependsOn: descriptor.dependsOn
    });
  });

  return deepFreeze({
    v: UPDATE_VERSION,
    kind: 'update-plan',
    service: next.service,
    changed: Object.freeze(changed),
    added: Object.freeze(added),
    removed: Object.freeze([]),
    order: Object.freeze(order),
    resources: Object.freeze(resources),
    artifactChanged,
    baseManifestDigest: next.base.manifestDigest,
    manifestDigest: digestOf(next),
    requiresApproval: true,
    approvalDigest: approval?.approvalDigest ?? null
  });
}

export function buildUninstallPlan({
  manifest, baseManifest, baseApproval, receipts, approval, preflight, consumedApprovalIds = [],
  serviceState, history, supersededApprovals, now = Math.floor(Date.now() / 1000)
} = {}) {
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'uninstall') fail('invalid_uninstall', 'Manifest kind must be uninstall');
  if (!baseManifest) fail('base_required', 'Uninstall needs the base manifest');
  const base = validateManifest(baseManifest);
  if (base.kind === 'uninstall') fail('invalid_uninstall', 'The base manifest is already an uninstall');
  if (base.service !== normalized.service) fail('invalid_uninstall', 'Uninstall service differs from its base');
  if (!sameFence(base.fence, normalized.fence)) fail('fence_mismatch', 'Uninstall cannot change the tenant fence');
  if (digestOf(base) !== normalized.base.manifestDigest) {
    fail('base_changed', 'The uninstall base manifest no longer matches');
  }
  if (artifactDigestOf(base) !== normalized.base.artifactDigest) {
    fail('base_changed', 'The uninstall base artifact no longer matches');
  }
  if (!baseApproval) fail('base_required', 'Uninstall needs the approval that created the current state');
  if (baseApproval.approvalDigest !== normalized.base.approvalDigest ||
      baseApproval.manifestDigest !== normalized.base.manifestDigest ||
      baseApproval.decision !== base.kind) {
    fail('base_changed', 'The uninstall base approval no longer matches');
  }
  if (!approval) fail('approval_required', 'Uninstall requires an uninstall approval');

  // A destructive plan is returned only after the same exact-approval
  // verification the write path uses: manifest, facts, artifact, scope,
  // preflight evidence and the approval lifetime are all re-derived. Owner
  // consent and the atomic single-use consumption stay at the trusted server
  // boundary; this function never treats a stored decision as enough.
  const verified = verifyApproval({
    approval,
    manifest: normalized,
    preflight,
    now,
    consumedApprovalIds,
    baseManifest: base
  });
  if (!verified.ok) {
    fail(verified.code ?? 'approval_invalid',
      verified.detail ?? 'The uninstall approval could not be verified');
  }

  const service = getService(base.service);
  const graph = buildResourceGraph(base);

  // The current state must be fully applied and unambiguous. Deleting on top of
  // an unknown provider outcome is how resources get orphaned. A chain with
  // duplicate terminal attempts can be "complete" in shape while carrying
  // validation errors, so both flags are required.
  const baseChain = verifyReceiptChain({
    manifest: base, approval: baseApproval, receipts: receipts ?? [], history, supersededApprovals, now
  });
  if (!baseChain.ok || !baseChain.complete) {
    fail('state_not_complete', 'The service is not fully applied; reconcile before uninstall', {
      codes: baseChain.codes,
      resumeFrom: baseChain.resumeFrom,
      requiresReconciliation: baseChain.requiresReconciliation
    });
  }

  const dispositions = new Map(normalized.resources.map(entry => [entry.key, entry.disposition]));
  const baseKeys = new Set(base.resources.map(entry => entry.key));
  for (const key of dispositions.keys()) {
    if (!baseKeys.has(key)) {
      fail('uninstall_unknown_resource', 'Uninstall names resource ' + key + ' that the base manifest does not have');
    }
  }
  for (const key of baseKeys) {
    if (!dispositions.has(key)) {
      fail('uninstall_missing_resource',
        'Every resource that exists must have an explicit uninstall disposition: ' + key);
    }
  }

  for (const entry of normalized.resources) {
    const descriptor = descriptorOf(service, entry.key);
    const parentKey = descriptor.uninstall.cascadeWith;
    if (!parentKey) continue;
    const parentDeletes = dispositions.get(parentKey) === 'delete';
    if (entry.disposition === 'cascade' && !parentDeletes) {
      fail('invalid_disposition',
        'Cascaded resource ' + entry.key + ' requires ' + parentKey + '=delete');
    }
    if (parentDeletes && entry.disposition !== 'cascade') {
      fail('cascade_required',
        'Resource ' + entry.key + ' is destroyed with ' + parentKey +
        '; its disposition must be cascade, not ' + entry.disposition);
    }
  }

  // Uninstall is a tenant-wide operation. Fenced service state names which
  // services are active. A prerequisite cannot be removed while an active
  // dependent still uses it, and a caller-supplied removal order proves
  // intent, not completion: nothing in the approval envelope binds it. Each
  // dependent is uninstalled first, under its own approval; the trusted
  // service state is re-read before this plan is built.
  if (!serviceState || typeof serviceState !== 'object' || Array.isArray(serviceState)) {
    fail('service_state_required', 'Uninstall needs fenced service dependency state');
  }
  if (Object.keys(serviceState).sort().join(',') !== 'activeServices,fence') {
    fail('invalid_service_state',
      'serviceState has exactly fence and activeServices; a removal order is not part of the contract');
  }
  const stateFence = validateFence(serviceState.fence);
  if (!sameFence(stateFence, normalized.fence)) {
    fail('fence_mismatch', 'The service state belongs to another tenant fence');
  }
  if (!Array.isArray(serviceState.activeServices) ||
      serviceState.activeServices.some(id => typeof id !== 'string') ||
      new Set(serviceState.activeServices).size !== serviceState.activeServices.length) {
    fail('invalid_service_state', 'activeServices must be a unique array of service ids');
  }
  const activeServices = [...serviceState.activeServices];
  for (const id of activeServices) getService(id);
  if (!activeServices.includes(base.service)) {
    fail('service_not_active', 'The uninstall service is not active in the supplied state');
  }
  const activeDependents = activeServices
    .filter(id => id !== base.service && transitiveDependencies(id).includes(base.service))
    .sort();
  if (activeDependents.length) {
    fail('active_dependents',
      'Cannot remove ' + base.service + ' while active services still depend on it; uninstall them first',
      { dependents: activeDependents });
  }

  const deletes = [...graph.order].filter(key => dispositions.get(key) === 'delete');
  const dataResources = deletes.filter(key => descriptorOf(service, key).uninstall.requiresDataDeletionAcknowledgement);
  if (dataResources.length && normalized.facts.deleteData !== true) {
    fail('data_deletion_acknowledgement_required',
      'Deleting this service requires explicit data deletion acknowledgement',
      { resources: dataResources });
  }
  if (normalized.facts.deleteData === true && dataResources.length === 0) {
    fail('delete_data_not_applicable', 'facts.deleteData is true but no resource holds private data');
  }

  const order = reverseOrder(graph.order.filter(key =>
    dispositions.get(key) === 'delete' ||
    dispositions.get(key) === 'manual' ||
    dispositions.get(key) === 'cascade'));
  const deletions = order
    .filter(key => dispositions.get(key) === 'delete')
    .map(key => {
      const descriptor = descriptorOf(service, key);
      if (!descriptor.operations.remove) {
        fail('delete_operation_missing', 'Resource ' + key + ' has no delete operation');
      }
      return deepFreeze({
        resourceKey: key,
        operation: descriptor.operations.remove,
        provider: descriptor.provider,
        dataDestruction: descriptor.uninstall.requiresDataDeletionAcknowledgement === true
      });
    });
  const cascaded = order
    .filter(key => dispositions.get(key) === 'cascade')
    .map(key => {
      const descriptor = descriptorOf(service, key);
      return deepFreeze({
        resourceKey: key,
        cascadedBy: descriptor.uninstall.cascadeWith,
        provider: descriptor.provider,
        dataDestruction: false
      });
    });
  const manual = order
    .filter(key => dispositions.get(key) === 'manual')
    .map(key => {
      const descriptor = descriptorOf(service, key);
      return deepFreeze({
        resourceKey: key,
        step: descriptor.uninstall.manualStep ?? null,
        reason: descriptor.uninstall.reason
      });
    });
  const retained = normalized.resources
    .filter(entry => entry.disposition === 'retain')
    .map(entry => deepFreeze({
      resourceKey: entry.key,
      reason: descriptorOf(service, entry.key).uninstall.reason
    }))
    .sort((a, b) => a.resourceKey.localeCompare(b.resourceKey));
  const destructiveEffects = Object.freeze([
    ...deletions.map(item => Object.freeze({
      resourceKey: item.resourceKey, effect: 'delete', cascadedBy: null
    })),
    ...cascaded.map(item => Object.freeze({
      resourceKey: item.resourceKey, effect: 'cascade', cascadedBy: item.cascadedBy
    }))
  ].sort((a, b) => a.resourceKey.localeCompare(b.resourceKey)));

  return deepFreeze({
    v: UPDATE_VERSION,
    kind: 'uninstall-plan',
    service: base.service,
    order: Object.freeze(order),
    deletions: Object.freeze(deletions),
    cascaded: Object.freeze(cascaded),
    destructiveEffects,
    manual: Object.freeze(manual),
    retained: Object.freeze(retained),
    activeServices: Object.freeze([...activeServices].sort()),
    dataDeletion: normalized.facts.deleteData === true,
    credentialsTouched: false,
    destructive: deletions.length > 0 || cascaded.length > 0,
    approvalDigest: approval.approvalDigest,
    baseManifestDigest: digestOf(base)
  });
}

export function assertUpdateChangesOnly(plan, allowedKeys) {
  const unexpected = plan.order.filter(key => !allowedKeys.includes(key));
  if (unexpected.length) fail('update_scope_exceeded', 'Update touches resources outside the approved set', { unexpected });
  return true;
}

export function resourceIdentityOf(manifest, resourceKey) {
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  const descriptor = descriptorOf(service, resourceKey);
  const entry = normalized.resources.find(resource => resource.key === resourceKey);
  if (!entry || descriptor.manual) return null;
  return resourceIdentity({
    fence: normalized.fence,
    serviceId: normalized.service,
    descriptor,
    params: entry.params
  });
}
