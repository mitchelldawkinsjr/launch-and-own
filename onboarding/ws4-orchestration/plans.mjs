// Exact owner-bound mutation plans.
//
// A mutation plan is the complete, ordered set of provider writes one approved
// execution may perform — nothing more. It is derived from the WS2 catalogue
// (dependency order, deterministic identity) and then bound to the WS3 approved
// execution, so every dispatch step answers three questions with digests:
//
//   1. Which provider write?  — one closed-registry operation id.
//   2. In whose accounts?     — the tenant fence digest recorded on the plan.
//   3. Under which approval? — the approval digest and execution id bound at
//                              authorization time, never re-derived from input.
//
// The same builder serves the review phase (before the owner decides) and the
// authorization phase (after the WS3 execution exists). Both derive identical
// steps, so `planDigest` proves the owner approved exactly what runs.
//
// Step roles reuse the closed WS2 operation effects: `create`/`delete` writes
// are provisioning, `mutate` writes are integration (they wire resources
// together — file commits, schema applies, domain attaches), and `read`
// operations are verification. A manifest never selects its own role.

import {
  buildResourceGraph,
  buildUpdatePlan,
  digestOf,
  deepFreeze,
  fenceDigest,
  getOperation,
  getService,
  isDigest,
  manifestDigest,
  reverseOrder,
  resourceIdentity,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import { assertNoCredentialMaterial } from '../../src/ws2-provisioning/manifest.mjs';
import { operationInExecution } from '../../src/ws3-security/index.mjs';
import { fail } from './errors.mjs';

export const PLAN_VERSION = 1;
export const PLAN_KIND = 'launch-and-own-mutation-plan';
export const STEP_ROLES = Object.freeze(['provisioning', 'integration', 'verification']);

const PLAN_KEYS = Object.freeze([
  'v', 'kind', 'service', 'decision', 'manifestDigest', 'fenceDigest', 'siteId',
  'planDigest', 'steps', 'retained', 'manual', 'cascaded'
]);
const STEP_KEYS = Object.freeze([
  'resourceKey', 'operationId', 'provider', 'resourceKind', 'providerName',
  'identityDigest', 'idempotencyKey', 'dependsOn', 'role', 'ownership', 'destructive'
]);

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

export function roleForOperation(operationId) {
  const operation = getOperation(operationId);
  if (operation.effect === 'create' || operation.effect === 'delete') return 'provisioning';
  if (operation.effect === 'mutate') return 'integration';
  return 'verification';
}

function stepFor({ normalized, descriptor, operation, params, destructive }) {
  const identity = resourceIdentity({
    fence: normalized.fence,
    serviceId: normalized.service,
    descriptor,
    params
  });
  return deepFreeze({
    resourceKey: descriptor.key,
    operationId: operation,
    provider: descriptor.provider,
    resourceKind: descriptor.kind,
    providerName: identity.providerName,
    identityDigest: identity.identityDigest,
    idempotencyKey: identity.idempotencyKey,
    dependsOn: Object.freeze([...descriptor.dependsOn]),
    role: roleForOperation(operation),
    ownership: descriptor.ownership,
    destructive: destructive === true
  });
}

function assertPreflightBound(normalized, preflight) {
  if (!preflight || preflight.manifestDigest !== digestOf(normalized)) {
    fail('plan_preflight_mismatch', 'The preflight report belongs to another manifest');
  }
  if (preflight.fence.site.id !== normalized.fence.site.id ||
      preflight.fence.owner.id !== normalized.fence.owner.id ||
      preflight.fence.account.accountId !== normalized.fence.account.accountId) {
    fail('plan_preflight_mismatch', 'The preflight report belongs to another tenant fence');
  }
}

function dispositionsOf(normalized, service) {
  const retained = [];
  const manual = [];
  const cascaded = [];
  if (normalized.kind === 'uninstall') {
    for (const entry of normalized.resources) {
      if (entry.disposition === 'retain') retained.push(entry.key);
      if (entry.disposition === 'manual') manual.push(entry.key);
      if (entry.disposition === 'cascade') cascaded.push(entry.key);
    }
  }
  return {
    retained: Object.freeze(retained.sort()),
    manual: Object.freeze(manual.sort()),
    cascaded: Object.freeze(cascaded.sort())
  };
}

export function buildMutationPlan({ manifest, preflight, baseManifest, currentManifest } = {}) {
  const normalized = validateManifest(manifest);
  assertPreflightBound(normalized, preflight);
  const service = getService(normalized.service);
  const steps = [];

  if (normalized.kind === 'uninstall') {
    if (!baseManifest) fail('base_required', 'An uninstall mutation plan needs the base manifest');
    const base = validateManifest(baseManifest);
    if (base.kind === 'uninstall') fail('invalid_history', 'The uninstall base is itself an uninstall');
    if (digestOf(base) !== normalized.base.manifestDigest) {
      fail('base_changed', 'The uninstall base manifest is not the approved base');
    }
    // Deletes run in reverse dependency order (WS2 §13). Only disposition
    // `delete` entries dispatch; retained, manual and cascaded resources are
    // recorded as plan facts, never as writes.
    const order = reverseOrder(buildResourceGraph(normalized).order);
    for (const key of order) {
      const descriptor = service.resources.find(resource => resource.key === key);
      const entry = normalized.resources.find(resource => resource.key === key);
      if (descriptor.manual || entry.disposition !== 'delete') continue;
      const operation = descriptor.operations.remove;
      if (!operation) {
        fail('delete_operation_missing', 'Resource ' + key + ' has no delete operation');
      }
      const baseEntry = base.resources.find(resource => resource.key === key);
      if (!baseEntry) fail('base_changed', 'Uninstall resource ' + key + ' is absent from the base');
      steps.push(stepFor({
        normalized,
        descriptor,
        operation,
        params: baseEntry.params,
        destructive: true
      }));
    }
  } else if (normalized.kind === 'update') {
    if (!currentManifest) {
      fail('base_required', 'An update mutation plan needs the current manifest it builds on');
    }
    const updatePlan = buildUpdatePlan({ currentManifest, nextManifest: normalized });
    for (const key of updatePlan.order) {
      const descriptor = service.resources.find(resource => resource.key === key);
      const entry = normalized.resources.find(resource => resource.key === key);
      steps.push(stepFor({
        normalized,
        descriptor,
        operation: descriptor.operations.apply,
        params: entry.params,
        destructive: false
      }));
    }
  } else {
    for (const key of buildResourceGraph(normalized).order) {
      const descriptor = service.resources.find(resource => resource.key === key);
      if (descriptor.manual) continue;
      const entry = normalized.resources.find(resource => resource.key === key);
      steps.push(stepFor({
        normalized,
        descriptor,
        operation: descriptor.operations.apply,
        params: entry.params,
        destructive: false
      }));
    }
  }

  const extra = dispositionsOf(normalized, service);
  const payload = {
    v: PLAN_VERSION,
    kind: PLAN_KIND,
    service: normalized.service,
    decision: normalized.kind,
    manifestDigest: manifestDigest(normalized),
    fenceDigest: fenceDigest(normalized.fence),
    siteId: normalized.fence.site.id,
    steps: Object.freeze(steps),
    retained: extra.retained,
    manual: extra.manual,
    cascaded: extra.cascaded
  };
  assertNoCredentialMaterial(payload, '$plan');
  return deepFreeze({ ...payload, planDigest: digestOf(payload) });
}

export function validateMutationPlan(plan) {
  if (!exactKeys(plan, PLAN_KEYS)) {
    fail('invalid_plan', 'Mutation plan has unexpected or missing fields');
  }
  if (plan.v !== PLAN_VERSION || plan.kind !== PLAN_KIND) {
    fail('invalid_plan', 'Unsupported mutation plan version or kind');
  }
  if (!Array.isArray(plan.steps) || !Array.isArray(plan.retained) ||
      !Array.isArray(plan.manual) || !Array.isArray(plan.cascaded)) {
    fail('invalid_plan', 'Mutation plan lists must be arrays');
  }
  for (const step of plan.steps) {
    if (!exactKeys(step, STEP_KEYS)) {
      fail('invalid_plan', 'Plan step ' + String(step.resourceKey) + ' has unexpected or missing fields');
    }
    if (!isDigest(step.identityDigest) || !isDigest(step.idempotencyKey)) {
      fail('invalid_plan', 'Plan step ' + String(step.resourceKey) + ' has invalid identity digests');
    }
    if (!STEP_ROLES.includes(step.role)) fail('invalid_plan', 'Unknown plan step role');
    getOperation(step.operationId);
  }
  const { planDigest, ...envelope } = plan;
  if (!isDigest(planDigest) || digestOf(envelope) !== planDigest) {
    fail('invalid_plan', 'The mutation plan digest does not match its contents');
  }
  assertNoCredentialMaterial(plan, '$plan');
  return deepFreeze(plan);
}

// Bind an already-reviewed plan to the WS3 approved execution. This is the
// authorization-time check: every step must be inside the execution's approved
// operation set with the same deterministic identity. For provision and
// uninstall decisions the execution must approve nothing beyond the plan. An
// update decision is the one widening the M0 contracts define: its approval
// scope carries the service's unchanged resources as verified base state
// (WS2 §12), so the execution names them too. They are never dispatched —
// dispatch is plan-driven, and the WS2 receipt chain refuses a current-phase
// receipt for an unchanged resource (`receipt_outside_update_scope`) — so the
// binding still proves the writable set is exactly the reviewed plan.
export function bindMutationPlan(plan, { approval, execution } = {}) {
  const normalized = validateMutationPlan(plan);
  if (!approval || !isDigest(approval.approvalDigest) ||
      approval.manifestDigest !== normalized.manifestDigest) {
    fail('plan_approval_mismatch', 'The approval does not cover this mutation plan');
  }
  if (!execution || execution.manifestDigest !== normalized.manifestDigest) {
    fail('plan_execution_mismatch', 'The approved execution covers another manifest');
  }
  for (const step of normalized.steps) {
    const approved = operationInExecution(execution, step.resourceKey, step.operationId);
    if (!approved) {
      fail('plan_execution_mismatch',
        'The execution does not approve ' + step.operationId + ' for ' + step.resourceKey,
        { resourceKey: step.resourceKey, operationId: step.operationId });
    }
    if (approved.identityDigest !== step.identityDigest ||
        approved.providerName !== step.providerName ||
        approved.provider !== step.provider ||
        approved.resourceKind !== step.resourceKind) {
      fail('plan_execution_identity_mismatch',
        'The approved identity for ' + step.resourceKey + ' differs from the plan');
    }
  }
  const planKeys = new Set(normalized.steps.map(step => step.resourceKey + ':' + step.operationId));
  for (const operation of execution.operations) {
    if (planKeys.has(operation.resourceKey + ':' + operation.operationId)) continue;
    if (normalized.decision !== 'update') {
      fail('plan_execution_extra',
        'The execution approves a write outside the reviewed plan: ' +
          operation.resourceKey + ':' + operation.operationId,
        { resourceKey: operation.resourceKey, operationId: operation.operationId });
    }
  }
  return deepFreeze({
    v: PLAN_VERSION,
    planDigest: normalized.planDigest,
    approvalDigest: approval.approvalDigest,
    executionId: execution.executionId,
    executionDigest: execution.executionDigest,
    service: normalized.service,
    decision: normalized.decision
  });
}

// The owner-facing projection for the review screen: provider names, operation
// effects and destructive flags in plain language, no digests to interpret.
export function previewMutationPlan(plan) {
  const normalized = validateMutationPlan(plan);
  const counts = { provisioning: 0, integration: 0, verification: 0 };
  const steps = normalized.steps.map(step => {
    counts[step.role] += 1;
    return deepFreeze({
      resourceKey: step.resourceKey,
      provider: step.provider,
      providerName: step.providerName,
      operationId: step.operationId,
      effect: getOperation(step.operationId).effect,
      role: step.role,
      ownership: step.ownership,
      destructive: step.destructive,
      dependsOn: step.dependsOn
    });
  });
  const payload = deepFreeze({
    v: PLAN_VERSION,
    kind: 'launch-and-own-mutation-plan-preview',
    service: normalized.service,
    decision: normalized.decision,
    fenceDigest: normalized.fenceDigest,
    siteId: normalized.siteId,
    planDigest: normalized.planDigest,
    manifestDigest: normalized.manifestDigest,
    counts: deepFreeze(counts),
    steps: Object.freeze(steps),
    destructive: Object.freeze(normalized.steps.filter(step => step.destructive)
      .map(step => step.resourceKey)),
    retained: normalized.retained,
    manual: normalized.manual,
    cascaded: normalized.cascaded
  });
  assertNoCredentialMaterial(payload, '$planPreview');
  return payload;
}

export function assertPlanOwnerBound(plan, fence) {
  const normalized = validateMutationPlan(plan);
  if (fenceDigest(fence) !== normalized.fenceDigest) {
    fail('plan_fence_mismatch', 'The mutation plan belongs to another tenant');
  }
  return true;
}

export function mutationStepFor(plan, resourceKey) {
  const normalized = validateMutationPlan(plan);
  return normalized.steps.find(step => step.resourceKey === resourceKey) ?? null;
}
