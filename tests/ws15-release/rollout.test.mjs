// WS15 — staged rollout and rollback tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildServiceGuide,
  formatRolloutPlan,
  nextStage,
  planRollback,
  planRollout,
  validateRollbackPlan,
  validateRolloutPlan
} from '../../onboarding/ws15-release/index.mjs';
import { NOW } from './support.mjs';

const PASSING = Object.freeze({
  security_review: 'pass',
  friction_verified: 'pass',
  guide: 'pass',
  disposable_pilot: 'pass',
  independent_pilot: 'pass',
  measured_owner_time: 'pass',
  rollout_and_rollback: 'pass'
});

const CURRENT = Object.freeze({ access: 'not_available', verification: 'ci_only' });
const DOMAIN_REHEARSAL = Object.freeze({
  service: 'domain', status: 'rehearsed', evidenceRef: 'rehearsal:domain/2026-12-03'
});

test('hosted beta needs the security review, friction measurement, guide and disposable pilot', () => {
  const plan = planRollout({
    service: 'domain',
    criteria: { ...PASSING, disposable_pilot: 'pending' },
    current: CURRENT,
    guide: buildServiceGuide({ serviceId: 'domain' })
  });
  assert.equal(plan.to.stage, 'hosted_beta');
  assert.equal(plan.ready, false);
  assert.deepEqual(plan.unmet, ['disposable_pilot']);
  assert.equal(validateRolloutPlan(plan).to.stage, 'hosted_beta');
});

test('the ladder blocks a promotion until every earlier stage is ready', () => {
  const plan = planRollout({
    service: 'domain',
    criteria: { ...PASSING, independent_pilot: 'pending', measured_owner_time: 'pending' },
    current: CURRENT,
    target: 'external_beta',
    guide: buildServiceGuide({ serviceId: 'domain' }),
    rollbackRehearsal: DOMAIN_REHEARSAL
  });
  assert.equal(plan.to.stage, 'external_beta');
  assert.deepEqual(plan.stages.map(stage => stage.stage), ['hosted_beta', 'external_beta']);
  assert.equal(plan.stages[0].status, 'ready');
  assert.equal(plan.stages[1].status, 'blocked');
  assert.deepEqual(plan.unmet, ['independent_pilot', 'measured_owner_time']);
  assert.equal(plan.ready, false);
});

test('external beta needs a rehearsed rollback', () => {
  const plan = planRollout({
    service: 'domain',
    criteria: PASSING,
    current: CURRENT,
    target: 'external_beta',
    guide: buildServiceGuide({ serviceId: 'domain' })
  });
  assert.deepEqual(plan.unmet, ['rollback_rehearsed']);
});

test('the rollout planner requires rehearsal evidence for the service being promoted', () => {
  const inputs = { service: 'forms', criteria: PASSING, current: CURRENT, target: 'external_beta' };
  const foreign = planRollout({ ...inputs, rollbackRehearsal: DOMAIN_REHEARSAL });
  assert.deepEqual(foreign.unmet, ['rollback_rehearsed']);
  assert.equal(foreign.ready, false);
  assert.throws(() => planRollout({
    ...inputs,
    rollbackRehearsal: { status: 'rehearsed', evidenceRef: 'rehearsal:unscoped' }
  }), error => error.code === 'invalid_rollback_rehearsal');
});

test('public needs an explicit owner release approval on top of independent evidence', () => {
  const withoutApproval = planRollout({
    service: 'domain',
    criteria: PASSING,
    current: CURRENT,
    target: 'public',
    guide: buildServiceGuide({ serviceId: 'domain' }),
    rollbackRehearsal: DOMAIN_REHEARSAL
  });
  assert.deepEqual(withoutApproval.unmet, ['owner_release_approval']);

  const withApproval = planRollout({
    service: 'domain',
    criteria: PASSING,
    current: CURRENT,
    target: 'public',
    guide: buildServiceGuide({ serviceId: 'domain' }),
    rollbackRehearsal: DOMAIN_REHEARSAL,
    ownerReleaseApproval: {
      evidenceRef: 'owner-approval:release/2026-12-04',
      approvedAt: NOW
    }
  });
  assert.equal(withApproval.ready, true);
  assert.equal(withApproval.to.access, 'public');
});

test('a promotion cannot jump, downgrade or start from public', () => {
  assert.throws(() => planRollout({
    service: 'domain',
    criteria: PASSING,
    current: { access: 'hosted_beta', verification: 'owner_live' },
    target: 'not_available',
    guide: buildServiceGuide({ serviceId: 'domain' })
  }), error => error.code === 'rollout_downgrade_requires_rollback');

  assert.throws(() => planRollout({
    service: 'domain',
    criteria: PASSING,
    current: { access: 'public', verification: 'independent_live' },
    guide: buildServiceGuide({ serviceId: 'domain' })
  }), error => error.code === 'rollout_already_public');

  assert.equal(nextStage('hosted_beta').stage, 'external_beta');
  assert.equal(nextStage('public'), null);
});

test('rollback returns availability and gates destructive data on export', () => {
  const formsGuide = buildServiceGuide({ serviceId: 'forms' });
  const plan = planRollback({
    service: 'forms',
    stage: 'hosted_beta',
    surface: 'service_activation',
    guide: formsGuide
  });
  assert.equal(plan.availability.access, 'not_available');
  assert.equal(plan.dataGate.destructive, true);
  assert.deepEqual(plan.dataGate.dataAtRisk, ['database']);
  assert.ok(plan.steps.some(step => step.safety === 'owner_export_first'));
  assert.match(plan.steps.find(step => step.id === 'keep-live-installs').action,
    /not a silent uninstall/i);
  assert.ok(plan.ownerKeep.length > 0);
  assert.equal(validateRollbackPlan(plan).service, 'forms');
});

test('a rollback plan claims no rehearsal until one is recorded', () => {
  const plan = planRollout({
    service: 'domain',
    criteria: PASSING,
    current: CURRENT,
    guide: buildServiceGuide({ serviceId: 'domain' })
  });
  assert.equal(plan.rollback.steps.length >= 4, true);
  assert.match(formatRolloutPlan(plan), /A plan is not live evidence/);
});

test('a tampered plan cannot claim readiness its stages do not show', () => {
  const plan = planRollout({
    service: 'domain',
    criteria: { ...PASSING, guide: 'pending' },
    current: CURRENT,
    guide: buildServiceGuide({ serviceId: 'domain' })
  });
  assert.equal(plan.ready, false);
  assert.throws(() => validateRolloutPlan({ ...plan, ready: true }),
    error => error.code === 'invalid_rollout_plan');
});
