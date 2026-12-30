// WS11 scoped plan and owner approval exact-digest tests (hub #313).
// The valid approval record below is a synthetic test fixture, not a real
// owner decision.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WS11_APPROVAL_NOTICE,
  WS11_OWNER_APPROVAL_SCHEMA,
  WS11_OWNER_APPROVAL_VERSION,
  WS11_PLAN_NOTICE,
  WS11_PLAN_SCHEMA,
  WS11_PLAN_SCOPE,
  WS11_PLAN_STATUS,
  WS11_PLAN_VERSION,
  Ws11PlanError,
  buildM2BaselineReport,
  buildOwnerApprovalRequirements,
  buildScopedPlan,
  collectM2ConventionObservations,
  computeBaselineDigest,
  computePlanDigest,
  confirmM2Conventions,
  validateScopedPlan,
  verifyOwnerApproval
} from '../../src/ws11-confirm/index.mjs';
import {
  collectRepositoryEvidence
} from '../../src/ws11-confirm/repository.mjs';

const clone = value => JSON.parse(JSON.stringify(value));
const hasCode = (result, code) => result.errors.some(error => error.code === code);

const repository = collectRepositoryEvidence();
const baseline = buildM2BaselineReport();
const conventions = confirmM2Conventions(collectM2ConventionObservations(), repository);
const plan = buildScopedPlan({ baselineReport: baseline, conventionsReport: conventions, repositoryEvidence: repository });

function validApproval(targetPlan = plan) {
  return {
    schema: WS11_OWNER_APPROVAL_SCHEMA,
    version: WS11_OWNER_APPROVAL_VERSION,
    notice: WS11_APPROVAL_NOTICE,
    scope: WS11_PLAN_SCOPE,
    reviewer: 'Synthetic Test Owner',
    role: 'Repository owner (test fixture)',
    decision: 'approved',
    recordedAt: '2026-12-30',
    planDigest: targetPlan.planDigest,
    notes: 'Test-only synthetic approval fixture; not a real owner approval.'
  };
}

test('scoped plan binds confirmed baseline, conventions, appearance, matrix, streams and stays pending owner approval', () => {
  assert.equal(plan.schema, WS11_PLAN_SCHEMA);
  assert.equal(plan.version, WS11_PLAN_VERSION);
  assert.equal(plan.notice, WS11_PLAN_NOTICE);
  assert.equal(plan.status, WS11_PLAN_STATUS);
  assert.equal(plan.scope, WS11_PLAN_SCOPE);
  assert.equal(plan.repository, 'mitchelldawkinsjr/launch-and-own');
  assert.equal(plan.canSelfApprove, false);
  assert.match(plan.planDigest, /^[a-f0-9]{64}$/);
  assert.equal(plan.planDigest, computePlanDigest(plan));
  assert.equal(plan.planDigest, computePlanDigest(clone(plan)));
  assert.equal(plan.baseline.digest, computeBaselineDigest(baseline));
  assert.equal(plan.baseline.report.ok, true);
  assert.equal(plan.baseline.foundationVariants.length, 10);
  assert.equal(plan.baseline.acceptedVersions['ws5-implement'].defaultRegistryModuleCount, 14);
  assert.equal(plan.conventions.report.ok, true);
  assert.equal(plan.conventions.contract.registry.rules.length >= 4, true);
  assert.equal(plan.appearanceDirection.status, 'final-original-appearance-direction-for-M3');
  assert.equal(plan.catalog.totalVariants, 35);
  assert.equal(plan.catalog.totalFamilies, 18);
  assert.equal(plan.catalog.acceptedCount, 10);
  assert.equal(plan.catalog.plannedCount, 25);
  assert.equal(plan.streams.length, 6);
  assert.deepEqual(plan.streams.map(stream => stream.id), ['WS12', 'WS13', 'WS14', 'WS15', 'WS16', 'WS17']);
  assert.equal(plan.streams.reduce((sum, stream) => sum + stream.variantCount, 0), 25);
  assert.equal(plan.pathAssignments.validation.ok, true);
  assert.equal(plan.evidence.repository.ok, true);
  assert.equal(plan.ownerApproval.ownerGate.includes('never creates an approval'), true);

  const again = buildScopedPlan({ baselineReport: baseline, conventionsReport: conventions, repositoryEvidence: repository });
  assert.equal(JSON.stringify(again), JSON.stringify(plan));

  const validation = validateScopedPlan(plan, {
    expectedPlanDigest: plan.planDigest,
    expectedBaselineDigest: computeBaselineDigest(baseline)
  });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.equal(validation.status, 'plan-verified');
  assert.equal(validation.scope, WS11_PLAN_SCOPE);
  assert.equal(validation.planDigest, plan.planDigest);
  assert.equal(validation.computedDigest, plan.planDigest);

  const approval = buildOwnerApprovalRequirements(plan);
  assert.equal(approval.required, true);
  assert.equal(approval.status, 'pending-owner-approval');
  assert.equal(approval.planDigest, plan.planDigest);
  assert.equal(approval.scope, WS11_PLAN_SCOPE);
  assert.ok(approval.requiredRecordFields.includes('planDigest'));
  assert.deepEqual(approval.errors, []);
});

test('plan builder refuses unconfirmed baseline, conventions or overlapping paths', () => {
  const failedBaseline = { ...baseline, ok: false, status: 'refused', errors: [{ code: 'x', path: 'x', message: 'x' }] };
  assert.throws(
    () => buildScopedPlan({ baselineReport: failedBaseline, conventionsReport: conventions }),
    error => error instanceof Ws11PlanError && error.code === 'baseline_not_confirmed'
  );
  const failedConventions = { ...conventions, ok: false, status: 'refused', errors: [{ code: 'y', path: 'y', message: 'y' }] };
  assert.throws(
    () => buildScopedPlan({ baselineReport: baseline, conventionsReport: failedConventions }),
    error => error instanceof Ws11PlanError && error.code === 'conventions_not_confirmed'
  );
  const purePlan = buildScopedPlan();
  assert.equal(purePlan.status, WS11_PLAN_STATUS);
  assert.equal(purePlan.evidence.repository, null);
  assert.equal(validateScopedPlan(purePlan).ok, true);
});

test('plan validation refuses stale, substituted, non-pending, self-approved, secret or callback plans', () => {
  assert.equal(validateScopedPlan(null).ok, false);
  assert.equal(validateScopedPlan('plan').ok, false);

  const approvedStatus = { ...clone(plan), status: 'owner-approved' };
  const approvedValidation = validateScopedPlan(approvedStatus);
  assert.equal(approvedValidation.ok, false);
  assert.ok(hasCode(approvedValidation, 'invalid_plan_status'));

  const selfApproved = { ...clone(plan), canSelfApprove: true };
  assert.ok(hasCode(validateScopedPlan(selfApproved), 'self_approval_forbidden'));

  const staleDigest = clone(plan);
  staleDigest.planDigest = 'f'.repeat(64);
  assert.ok(hasCode(validateScopedPlan(staleDigest), 'stale_or_substituted_plan_digest'));

  const wrongExpectedDigest = validateScopedPlan(plan, { expectedPlanDigest: 'e'.repeat(64) });
  assert.equal(wrongExpectedDigest.ok, false);
  assert.ok(hasCode(wrongExpectedDigest, 'stale_or_substituted_plan_digest'));

  const wrongExpectedBaseline = validateScopedPlan(plan, { expectedBaselineDigest: 'd'.repeat(64) });
  assert.equal(wrongExpectedBaseline.ok, false);
  assert.ok(hasCode(wrongExpectedBaseline, 'stale_or_substituted_baseline'));

  const tamperedBaseline = clone(plan);
  tamperedBaseline.baseline.report.summary.failed = 1;
  assert.ok(hasCode(validateScopedPlan(tamperedBaseline), 'stale_or_substituted_baseline_digest'));

  const tamperedConventions = clone(plan);
  tamperedConventions.conventions.report.ok = false;
  assert.equal(validateScopedPlan(tamperedConventions).ok, false);

  const unknownField = { ...clone(plan), unexpected: true };
  assert.ok(hasCode(validateScopedPlan(unknownField), 'unknown_plan_field'));

  const missingField = clone(plan);
  delete missingField.catalog;
  assert.ok(hasCode(validateScopedPlan(missingField), 'missing_plan_field'));

  const secretPlan = clone(plan);
  secretPlan.evidence.leak = 'ghp_' + 'b'.repeat(24);
  assert.ok(hasCode(validateScopedPlan(secretPlan), 'secret_detected'));

  let callbackCalls = 0;
  const callbackPlan = clone(plan);
  callbackPlan.ownerApproval = {
    ...callbackPlan.ownerApproval,
    onApprove: () => {
      callbackCalls += 1;
      return 'approved';
    }
  };
  const callbackResult = validateScopedPlan(callbackPlan);
  assert.equal(callbackResult.ok, false);
  assert.ok(hasCode(callbackResult, 'callback_not_allowed'));
  assert.equal(callbackCalls, 0, 'plan callback must never be invoked');

  let getterCalls = 0;
  const getterPlan = clone(plan);
  Object.defineProperty(getterPlan, 'trapPlan', {
    enumerable: true,
    configurable: true,
    get() {
      getterCalls += 1;
      return 'executed';
    }
  });
  const getterResult = validateScopedPlan(getterPlan);
  assert.equal(getterResult.ok, false);
  assert.ok(hasCode(getterResult, 'callback_not_allowed'));
  assert.equal(getterCalls, 0, 'plan getter must never be invoked');
});

test('owner approval accepts only approved exact plan digest and scope with safe text', () => {
  const record = validApproval();
  const verified = verifyOwnerApproval(record, {
    plan,
    expectedPlanDigest: plan.planDigest,
    expectedBaselineDigest: computeBaselineDigest(baseline)
  });
  assert.equal(verified.ok, true, JSON.stringify(verified.errors));
  assert.equal(verified.status, 'owner-approved');
  assert.equal(verified.scope, WS11_PLAN_SCOPE);
  assert.equal(verified.planDigest, plan.planDigest);

  const acceptedAsWritten = verifyOwnerApproval(record, { plan });
  assert.equal(acceptedAsWritten.ok, true);
  const before = JSON.stringify(record);
  verifyOwnerApproval(record, { plan });
  assert.equal(JSON.stringify(record), before);
});

test('owner approval refuses missing/stale plan, non-approval, substituted digest, unknown fields, secrets and callbacks', () => {
  const record = validApproval();
  const missingPlan = verifyOwnerApproval(record, {});
  assert.equal(missingPlan.ok, false);
  assert.ok(hasCode(missingPlan, 'missing_plan'));

  for (const decision of ['changes-requested', 'rejected']) {
    const refused = verifyOwnerApproval({ ...record, decision }, { plan });
    assert.equal(refused.ok, false);
    assert.ok(hasCode(refused, 'owner_not_approved'));
  }
  const invalidDecision = verifyOwnerApproval({ ...record, decision: 'pending-owner-approval' }, { plan });
  assert.equal(invalidDecision.ok, false);
  assert.ok(hasCode(invalidDecision, 'invalid_approval_decision'));

  const wrongScope = verifyOwnerApproval({ ...record, scope: 'M2' }, { plan });
  assert.equal(wrongScope.ok, false);
  assert.ok(hasCode(wrongScope, 'invalid_approval_scope'));

  const wrongDigest = verifyOwnerApproval({ ...record, planDigest: 'f'.repeat(64) }, { plan });
  assert.equal(wrongDigest.ok, false);
  assert.ok(hasCode(wrongDigest, 'plan_digest_mismatch'));

  const wrongExpectedDigest = verifyOwnerApproval(record, { plan, expectedPlanDigest: 'e'.repeat(64) });
  assert.equal(wrongExpectedDigest.ok, false);
  assert.ok(hasCode(wrongExpectedDigest, 'stale_or_substituted_plan_digest'));

  const badDate = verifyOwnerApproval({ ...record, recordedAt: '30-12-2026' }, { plan });
  assert.equal(badDate.ok, false);
  assert.ok(hasCode(badDate, 'invalid_approval_date'));

  const unknownField = verifyOwnerApproval({ ...record, unexpected: true }, { plan });
  assert.equal(unknownField.ok, false);
  assert.ok(hasCode(unknownField, 'unknown_approval_field'));

  const missingField = { ...record };
  delete missingField.reviewer;
  assert.ok(hasCode(verifyOwnerApproval(missingField, { plan }), 'missing_approval_field'));

  const unsafeText = verifyOwnerApproval({ ...record, reviewer: '<script>alert(1)</script>' }, { plan });
  assert.equal(unsafeText.ok, false);
  assert.ok(unsafeText.errors.some(error => error.code === 'forbidden_markup'));

  const secretRecord = verifyOwnerApproval({ ...record, notes: 'ghp_' + 'c'.repeat(24) }, { plan });
  assert.equal(secretRecord.ok, false);
  assert.ok(hasCode(secretRecord, 'secret_detected'));

  const stalePlan = clone(plan);
  stalePlan.planDigest = 'a'.repeat(64);
  const staleVerification = verifyOwnerApproval(record, { plan: stalePlan });
  assert.equal(staleVerification.ok, false);

  let callbackCalls = 0;
  const callbackRecord = {
    ...validApproval(),
    onApprove: () => {
      callbackCalls += 1;
      return 'approved';
    }
  };
  const callbackVerification = verifyOwnerApproval(callbackRecord, { plan });
  assert.equal(callbackVerification.ok, false);
  assert.ok(hasCode(callbackVerification, 'callback_not_allowed'));
  assert.equal(callbackCalls, 0, 'approval callback must never be invoked');

  let getterCalls = 0;
  const getterRecord = validApproval();
  Object.defineProperty(getterRecord, 'trapApproval', {
    enumerable: true,
    configurable: true,
    get() {
      getterCalls += 1;
      return 'executed';
    }
  });
  const getterVerification = verifyOwnerApproval(getterRecord, { plan });
  assert.equal(getterVerification.ok, false);
  assert.ok(hasCode(getterVerification, 'callback_not_allowed'));
  assert.equal(getterCalls, 0, 'approval getter must never be invoked');

  let optionCalls = 0;
  verifyOwnerApproval(record, {
    plan,
    onApprove: () => {
      optionCalls += 1;
    }
  });
  assert.equal(optionCalls, 0, 'extra callback options must never be invoked');

  assert.equal(verifyOwnerApproval(null, { plan }).ok, false);
  assert.equal(verifyOwnerApproval('approved', { plan }).ok, false);
});
