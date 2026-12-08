// Exact owner-bound mutation plans (WS4).
//
// A plan is the complete ordered write set one approved execution may perform.
// These tests prove the plan is derived (never assembled from input), that it
// is bound to the approval and the WS3 execution, and that the owner-facing
// preview tells the truth.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApprovalRequest,
  buildPreflightReport,
  fenceDigest,
  manifestDigest
} from '../../src/ws2-provisioning/index.mjs';
import { buildApprovedExecution } from '../../src/ws3-security/index.mjs';
import {
  assertPlanOwnerBound,
  bindMutationPlan,
  buildMutationPlan,
  mutationStepFor,
  previewMutationPlan,
  roleForOperation,
  validateMutationPlan
} from '../../onboarding/ws4-orchestration/index.mjs';
import {
  FENCE,
  NOW,
  RESOURCE_PARAMS,
  commit,
  file,
  makeManifest,
  makeSnapshot,
  makeUninstallManifest
} from '../fixtures/ws2-provisioning/scenario.mjs';

const APPROVAL_ID = '5e'.repeat(16);

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function preflightFor(manifest, snapshot) {
  return buildPreflightReport({ manifest, capabilitySnapshot: snapshot, now: NOW + 1 });
}

test('a zip launch plan follows catalogue dependency order with derived identities', () => {
  const manifest = makeManifest('zip_launch');
  const preflight = preflightFor(manifest, makeSnapshot());
  const plan = buildMutationPlan({ manifest, preflight });
  assert.deepEqual(plan.steps.map(step => step.resourceKey),
    ['repository', 'files', 'pages_project', 'analytics_site']);
  assert.equal(plan.decision, 'provision');
  assert.equal(plan.steps[0].providerName, 'esp-willow-studio');
  assert.equal(plan.steps[1].providerName, 'esp-willow-studio#main');
  assert.equal(plan.steps[2].providerName, 'esp-willow-studio-site');
  assert.equal(plan.fenceDigest, fenceDigest(FENCE));
  assert.equal(plan.manifestDigest, manifestDigest(manifest));
  for (const step of plan.steps) {
    assert.equal(typeof step.identityDigest, 'string');
    assert.equal(typeof step.idempotencyKey, 'string');
    assert.equal(step.ownership, 'customer');
    assert.equal(step.destructive, false);
    // No params, no endpoints, no credential material on a plan step.
    assert.deepEqual(Object.keys(step).sort(),
      ['dependsOn', 'destructive', 'idempotencyKey', 'identityDigest',
        'operationId', 'ownership', 'provider', 'providerName', 'resourceKey', 'resourceKind', 'role']);
  }
});

test('step roles reuse the closed WS2 operation effects', () => {
  assert.equal(roleForOperation('github.repository.create'), 'provisioning');
  assert.equal(roleForOperation('github.files.commit'), 'integration');
  assert.equal(roleForOperation('cloudflare.d1.schema.apply'), 'integration');
  assert.equal(roleForOperation('cloudflare.pages.domain.attach'), 'integration');
  assert.equal(roleForOperation('cloudflare.pages.preview_policy.verify'), 'verification');
  assert.equal(roleForOperation('cloudflare.pages.project.delete'), 'provisioning');
});

test('a forms plan orders its five writes by the catalogue graph', () => {
  const manifest = makeManifest('forms');
  const preflight = preflightFor(manifest, makeSnapshot());
  const plan = buildMutationPlan({ manifest, preflight });
  assert.deepEqual(plan.steps.map(step => step.resourceKey),
    ['database', 'turnstile_widget', 'schema', 'worker', 'site_connection']);
  assert.equal(plan.steps.find(step => step.resourceKey === 'schema').role, 'integration');
  assert.equal(plan.steps.find(step => step.resourceKey === 'database').role, 'provisioning');
});

test('a plan refuses a preflight report from another manifest or tenant', () => {
  const manifest = makeManifest('zip_launch');
  const other = makeManifest('zip_launch', { fence: { ...FENCE, site: { id: 'site_other', slug: 'other-shop' } } });
  throwsCode(() => buildMutationPlan({ manifest, preflight: preflightFor(other, makeSnapshot()) }),
    'plan_preflight_mismatch');
});

test('an uninstall plan deletes in reverse order and only what is approved for deletion', () => {
  const base = makeManifest('zip_launch');
  const manifest = makeUninstallManifest(base, {
    dispositions: { repository: 'retain', files: 'retain', pages_project: 'delete', analytics_site: 'delete' },
    approvalDigest: '9'.repeat(64)
  });
  const preflight = preflightFor(manifest, makeSnapshot());
  const plan = buildMutationPlan({ manifest, preflight, baseManifest: base });
  assert.deepEqual(plan.steps.map(step => step.resourceKey), ['analytics_site', 'pages_project']);
  assert.ok(plan.steps.every(step => step.destructive === true));
  assert.ok(plan.steps.every(step => step.operationId.endsWith('.delete') || step.operationId.endsWith('.remove')));
  assert.deepEqual([...plan.retained], ['files', 'repository']);
  // Identity comes from the base manifest's params, not the uninstall entries.
  assert.equal(plan.steps.find(step => step.resourceKey === 'pages_project').providerName,
    'esp-willow-studio-site');
});

test('an uninstall plan refuses a missing or mismatched base', () => {
  const base = makeManifest('zip_launch');
  const manifest = makeUninstallManifest(base, {
    dispositions: { pages_project: 'delete' }, approvalDigest: '9'.repeat(64)
  });
  const preflight = preflightFor(manifest, makeSnapshot());
  throwsCode(() => buildMutationPlan({ manifest, preflight }), 'base_required');
  const otherBase = makeManifest('zip_launch', {
    resources: { ...RESOURCE_PARAMS.zip_launch, files: commit('Other', [file('public/index.html', '6')]) }
  });
  throwsCode(() => buildMutationPlan({ manifest, preflight, baseManifest: otherBase }), 'base_changed');
});

test('an update plan lists only the changed resources with stable identity', () => {
  const current = makeManifest('zip_launch');
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: '7'.repeat(64),
      revision: 'rev-1'
    },
    artifact: { ...current.artifact, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const preflight = preflightFor(next, makeSnapshot());
  const plan = buildMutationPlan({ manifest: next, preflight, currentManifest: current });
  assert.deepEqual(plan.steps.map(step => step.resourceKey), ['files']);
  assert.equal(plan.decision, 'update');
  assert.equal(plan.steps[0].identityDigest,
    buildMutationPlan({ manifest: current, preflight: preflightFor(current, makeSnapshot()) })
      .steps.find(step => step.resourceKey === 'files').identityDigest);
  throwsCode(() => buildMutationPlan({ manifest: next, preflight }), 'base_required');
});

test('a tampered plan never validates', () => {
  const manifest = makeManifest('zip_launch');
  const plan = buildMutationPlan({ manifest, preflight: preflightFor(manifest, makeSnapshot()) });
  throwsCode(() => validateMutationPlan({ ...plan, planDigest: '0'.repeat(64) }), 'invalid_plan');
  const smuggled = validateMutationPlan(plan);
  throwsCode(() => validateMutationPlan({ ...smuggled, extra: 'no' }), 'invalid_plan');
  const roleSwap = { ...smuggled, steps: smuggled.steps.map(step => ({ ...step, role: 'verification' })) };
  throwsCode(() => validateMutationPlan(roleSwap), 'invalid_plan');
});

test('a plan is bound to the approval and execution that will run it', () => {
  const manifest = makeManifest('zip_launch');
  const preflight = preflightFor(manifest, makeSnapshot());
  const plan = buildMutationPlan({ manifest, preflight });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  const execution = buildApprovedExecution({ approval, manifest, preflight, now: NOW + 3 });
  const binding = bindMutationPlan(plan, { approval, execution });
  assert.equal(binding.planDigest, plan.planDigest);
  assert.equal(binding.approvalDigest, approval.approvalDigest);
  assert.equal(binding.executionId, execution.executionId);

  const otherManifest = makeManifest('zip_launch', {
    resources: { ...RESOURCE_PARAMS.zip_launch, files: commit('Elsewhere', [file('public/index.html', '5')]) }
  });
  const otherApproval = buildApprovalRequest({
    manifest: otherManifest, preflight: preflightFor(otherManifest, makeSnapshot()),
    approvalId: '6e'.repeat(16), issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  throwsCode(() => bindMutationPlan(plan, { approval: otherApproval, execution }), 'plan_approval_mismatch');
  throwsCode(() => bindMutationPlan(plan, { approval, execution: { ...execution, manifestDigest: '0'.repeat(64) } }),
    'plan_execution_mismatch');
});

test('an execution approving a write outside a provision plan is refused', () => {
  const manifest = makeManifest('zip_launch');
  const preflight = preflightFor(manifest, makeSnapshot());
  const plan = buildMutationPlan({ manifest, preflight });
  const approval = buildApprovalRequest({
    manifest, preflight, approvalId: APPROVAL_ID, issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  const execution = buildApprovedExecution({ approval, manifest, preflight, now: NOW + 3 });
  // A tampered execution that also approves a write no reviewed plan carries.
  const widened = {
    ...execution,
    operations: [...execution.operations, {
      ...execution.operations[0],
      resourceKey: 'bogus_resource',
      operationId: 'github.repository.create'
    }]
  };
  throwsCode(() => bindMutationPlan(plan, { approval, execution: widened }), 'plan_execution_extra');
});

test('an update execution may carry unchanged resources; its plan may not', () => {
  const current = makeManifest('zip_launch');
  const basePreflight = preflightFor(current, makeSnapshot());
  const baseApproval = buildApprovalRequest({
    manifest: current, preflight: basePreflight, approvalId: '8e'.repeat(16),
    issuedAt: NOW + 2, expiresAt: NOW + 600
  });
  const next = makeManifest('zip_launch', {
    kind: 'update',
    base: {
      manifestDigest: manifestDigest(current),
      artifactDigest: current.artifact.digest,
      approvalDigest: baseApproval.approvalDigest,
      revision: 'rev-1'
    },
    artifact: { ...current.artifact, digest: 'b'.repeat(64) },
    resources: {
      ...RESOURCE_PARAMS.zip_launch,
      files: commit('Update Willow Studio', [file('public/index.html', '9')])
    }
  });
  const preflight = preflightFor(next, makeSnapshot());
  const plan = buildMutationPlan({ manifest: next, preflight, currentManifest: current });
  const approval = buildApprovalRequest({
    manifest: next, preflight, approvalId: '9e'.repeat(16),
    issuedAt: NOW + 2, expiresAt: NOW + 600, baseManifest: current
  });
  const execution = buildApprovedExecution({
    approval, manifest: next, preflight, baseManifest: current, now: NOW + 3
  });
  // The execution covers all four resources (carried state), the plan one.
  assert.ok(execution.operations.length > plan.steps.length);
  const binding = bindMutationPlan(plan, { approval, execution });
  assert.equal(binding.decision, 'update');
});

test('the owner-facing preview reports effects, roles and destructive writes without params', () => {
  const base = makeManifest('zip_launch');
  const uninstall = makeUninstallManifest(base, {
    dispositions: { repository: 'retain', files: 'retain', pages_project: 'delete', analytics_site: 'delete' },
    approvalDigest: '9'.repeat(64)
  });
  const plan = buildMutationPlan({
    manifest: uninstall, preflight: preflightFor(uninstall, makeSnapshot()), baseManifest: base
  });
  const preview = previewMutationPlan(plan);
  assert.equal(preview.kind, 'launch-and-own-mutation-plan-preview');
  assert.deepEqual(preview.counts, { provisioning: 2, integration: 0, verification: 0 });
  assert.deepEqual([...preview.destructive], ['analytics_site', 'pages_project']);
  assert.deepEqual([...preview.retained], ['files', 'repository']);
  assert.ok(preview.steps.every(step => typeof step.effect === 'string'));
  assert.ok(preview.steps.every(step => !('params' in step)));
  assert.equal(mutationStepFor(plan, 'pages_project').operationId, 'cloudflare.pages.project.delete');
  assert.equal(mutationStepFor(plan, 'repository'), null);
});

test('a plan is owner-bound: another tenant cannot adopt it', () => {
  const manifest = makeManifest('zip_launch');
  const plan = buildMutationPlan({ manifest, preflight: preflightFor(manifest, makeSnapshot()) });
  assert.equal(assertPlanOwnerBound(plan, FENCE), true);
  const otherFence = { ...FENCE, site: { id: 'site_other', slug: 'other-shop' } };
  throwsCode(() => assertPlanOwnerBound(plan, otherFence), 'plan_fence_mismatch');
});
