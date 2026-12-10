// WS15 — staged rollout and rollback plans.
//
// The ladder mirrors the distribution release gate:
//
//   not_available → hosted_beta (owner-live evidence)
//                 → external_beta (independent-live evidence)
//                 → public (independent-live + explicit owner release approval)
//
// A stage is ready only when every earlier stage is ready too, so a proposal
// cannot jump from nothing to public because one file says so. Rollback is a
// plan, not an action: it returns availability to `not_available`, keeps live
// installations usable, and routes each installed copy through the documented
// uninstall with its export/acknowledgement gate. Nothing here writes the
// release matrix; `matrix.mjs` owns the reviewed proposal.

import { SERVICE_IDS, deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { uninstallRiskFor } from '../ws12-operational/index.mjs';
import { refuse } from './errors.mjs';
import {
  exactKeys,
  isPlainObject,
  isoOrRefuse,
  oneOf,
  textOrRefuse
} from './guards.mjs';
import { assertRedacted } from './redaction.mjs';
import {
  RELEASE_VERSION,
  ROLLBACK_PLAN_KIND,
  ROLLOUT_LADDER,
  ROLLOUT_PLAN_KIND,
  ROLLOUT_STAGES
} from './criteria.mjs';

const STEP_SAFETY = Object.freeze(['no_data_loss', 'owner_export_first', 'owner_acknowledgement']);
const EVIDENCE_REF = /^[a-z0-9][a-z0-9._:/-]{2,120}$/i;

function ladderIndex(stage) {
  const index = ROLLOUT_STAGES.indexOf(stage);
  if (index < 0) refuse('unknown_rollout_stage', 'Unknown rollout stage: ' + String(stage));
  return index;
}

function stageEntry(stage) {
  return ROLLOUT_LADDER[ladderIndex(stage)];
}

function currentStageOf(current) {
  if (!isPlainObject(current)) {
    refuse('invalid_rollout_current', 'A rollout needs the current access and verification stage');
  }
  const entry = ROLLOUT_LADDER.find(item => item.access === current.access);
  if (!entry) {
    refuse('invalid_rollout_current', 'The current access is not on the release ladder');
  }
  return entry;
}

function criterionStatus(criteria, id) {
  if (!isPlainObject(criteria)) return 'pending';
  const status = criteria[id];
  return typeof status === 'string' ? status : 'pending';
}

function satisfied(status) {
  return status === 'pass' || status === 'not_applicable';
}

function requirementStatus(requirement, context) {
  if (requirement === 'rollback_rehearsed') {
    return context.rehearsal?.status === 'rehearsed' ? 'pass' : 'pending';
  }
  if (requirement === 'owner_release_approval') {
    return context.ownerReleaseApproval ? 'pass' : 'pending';
  }
  if (requirement === 'rollout_and_rollback') {
    // The plan exists by construction and carries a validated rollback.
    return 'pass';
  }
  return criterionStatus(context.criteria, requirement);
}

function normalizeOwnerApproval(approval) {
  if (approval === null || approval === undefined) return null;
  if (!isPlainObject(approval) || !exactKeys(approval, ['evidenceRef', 'approvedAt'])) {
    refuse('invalid_owner_release_approval',
      'An owner release approval names one redacted evidence reference and its date');
  }
  if (typeof approval.evidenceRef !== 'string' || !EVIDENCE_REF.test(approval.evidenceRef)) {
    refuse('invalid_owner_release_approval', 'The approval evidence reference is malformed');
  }
  isoOrRefuse(approval.approvedAt, 'ownerReleaseApproval.approvedAt');
  return Object.freeze({
    evidenceRef: approval.evidenceRef,
    approvedAt: approval.approvedAt
  });
}

export function validateRollbackRehearsal(rehearsal) {
  if (!isPlainObject(rehearsal) || !exactKeys(rehearsal, ['service', 'status', 'evidenceRef']) ||
      !oneOf(rehearsal.service, SERVICE_IDS) ||
      rehearsal.status !== 'rehearsed' ||
      typeof rehearsal.evidenceRef !== 'string' ||
      !EVIDENCE_REF.test(rehearsal.evidenceRef)) {
    refuse('invalid_rollback_rehearsal',
      'A rollback rehearsal needs a catalogue service and a redacted evidence reference');
  }
  assertRedacted(rehearsal, '$rollbackRehearsal');
  return Object.freeze({ service: rehearsal.service, status: 'rehearsed', evidenceRef: rehearsal.evidenceRef });
}

function uninstallGate(service, guide) {
  if (guide?.uninstall) {
    return {
      destructive: guide.uninstall.destructive,
      exportRequired: guide.uninstall.exportRequired,
      dataAtRisk: [...guide.uninstall.dataAtRisk],
      contractNote: guide.uninstall.contractNote,
      whatYouKeep: [...guide.uninstall.whatYouKeep]
    };
  }
  const risk = uninstallRiskFor(service);
  return {
    destructive: risk.destructive,
    exportRequired: risk.destructive,
    dataAtRisk: [...risk.dataAtRisk],
    contractNote: null,
    whatYouKeep: ['Your provider accounts, repository and data stay yours.']
  };
}

/**
 * Build the rollback plan for the current stage. It never uninstalls anything:
 * it returns availability to `not_available` and leaves each installed copy to
 * its own explicit uninstall decision.
 */
export function planRollback({ service, stage, surface = null, guide = null } = {}) {
  if (!oneOf(service, SERVICE_IDS)) {
    refuse('unknown_service', 'A rollback plan names a service the catalogue knows');
  }
  if (!oneOf(stage, ROLLOUT_STAGES)) {
    refuse('unknown_rollout_stage', 'A rollback plan names a known rollout stage');
  }
  if (surface !== null && (typeof surface !== 'string' || !/^[a-z][a-z0-9_]{2,40}$/.test(surface))) {
    refuse('invalid_surface', 'A rollback plan names a release-matrix surface or none');
  }
  const gate = uninstallGate(service, guide);
  const steps = [
    Object.freeze({
      id: 'pause-activations',
      action: 'Stop new activations for this service. The release matrix returns to not available only after orchestration review.',
      safety: 'no_data_loss'
    }),
    Object.freeze({
      id: 'keep-live-installs',
      action: 'Leave already-installed services usable and visible; rollback is not a silent uninstall.',
      safety: 'no_data_loss'
    }),
    Object.freeze({
      id: gate.destructive ? 'owner-data-decision' : 'no-stored-data',
      action: gate.destructive
        ? 'Each owner exports the stored data or explicitly acknowledges deletion before removing an installed copy.'
        : 'No stored customer data is deleted by rolling this service back.',
      safety: gate.destructive ? 'owner_export_first' : 'no_data_loss'
    }),
    Object.freeze({
      id: 'verify-result',
      action: 'Verify the installed-service list and that no provider resource was recreated by the rollback.',
      safety: 'no_data_loss'
    }),
    Object.freeze({
      id: 'record-evidence',
      action: 'Record the redacted rollback evidence; an untested plan is reported as not rehearsed.',
      safety: 'no_data_loss'
    })
  ];
  return deepFreeze({
    v: RELEASE_VERSION,
    kind: ROLLBACK_PLAN_KIND,
    service,
    stage,
    surface,
    steps,
    availability: Object.freeze({ access: 'not_available', verification: 'ci_only' }),
    dataGate: Object.freeze({
      destructive: gate.destructive,
      exportRequired: gate.exportRequired,
      dataAtRisk: Object.freeze([...gate.dataAtRisk])
    }),
    contractNote: gate.contractNote,
    ownerKeep: Object.freeze([...gate.whatYouKeep])
  });
}

export function validateRollbackPlan(plan) {
  if (!exactKeys(plan, [
    'v', 'kind', 'service', 'stage', 'surface', 'steps', 'availability', 'dataGate',
    'contractNote', 'ownerKeep'
  ])) {
    refuse('invalid_rollback_plan', 'A rollback plan has unexpected or missing fields');
  }
  if (plan.v !== RELEASE_VERSION || plan.kind !== ROLLBACK_PLAN_KIND) {
    refuse('invalid_rollback_plan', 'Unsupported rollback plan version or kind');
  }
  if (!oneOf(plan.service, SERVICE_IDS) || !oneOf(plan.stage, ROLLOUT_STAGES)) {
    refuse('invalid_rollback_plan', 'A rollback plan names a known service and stage');
  }
  if (!Array.isArray(plan.steps) || plan.steps.length < 4) {
    refuse('invalid_rollback_plan', 'A rollback plan needs pause, retention, data and verification steps');
  }
  for (const step of plan.steps) {
    if (!isPlainObject(step) || !exactKeys(step, ['id', 'action', 'safety']) ||
        typeof step.id !== 'string' || !EVIDENCE_REF.test(step.id) ||
        typeof step.action !== 'string' || step.action.length < 10 ||
        !oneOf(step.safety, STEP_SAFETY)) {
      refuse('invalid_rollback_plan', 'Each rollback step names an id, an action and its data safety');
    }
  }
  if (!Array.isArray(plan.dataGate?.dataAtRisk) ||
      typeof plan.dataGate.destructive !== 'boolean' ||
      plan.dataGate.exportRequired !== plan.dataGate.destructive) {
    refuse('invalid_rollback_plan', 'A rollback plan states the data gate honestly');
  }
  if (plan.dataGate.destructive &&
      !plan.steps.some(step => step.safety === 'owner_export_first')) {
    refuse('rollback_export_missing', 'A destructive rollback needs the export-or-acknowledge step');
  }
  if (!isPlainObject(plan.availability) || plan.availability.access !== 'not_available') {
    refuse('invalid_rollback_plan', 'Rollback returns availability to not available');
  }
  if (!Array.isArray(plan.ownerKeep) || plan.ownerKeep.length === 0) {
    refuse('invalid_rollback_plan', 'A rollback plan states what the owner keeps');
  }
  assertRedacted(plan, '$rollbackPlan');
  return deepFreeze(plan);
}

/**
 * Plan the ladder from the current stage to the target (default: the next
 * stage). Every intermediate stage is evaluated, so a target cannot skip a
 * gate.
 */
export function planRollout({
  service,
  criteria = {},
  current = { access: 'not_available', verification: 'ci_only' },
  target = null,
  guide = null,
  surface = null,
  rollbackRehearsal = null,
  ownerReleaseApproval = null
} = {}) {
  if (!oneOf(service, SERVICE_IDS)) {
    refuse('unknown_service', 'A rollout plan names a service the catalogue knows');
  }
  const from = currentStageOf(current);
  const fromIndex = ladderIndex(from.stage);
  if (fromIndex === ROLLOUT_STAGES.length - 1) {
    refuse('rollout_already_public', 'There is no later stage to promote');
  }
  const next = ROLLOUT_STAGES[fromIndex + 1];
  const toStage = target ?? next;
  const toIndex = ladderIndex(toStage);
  if (toIndex <= fromIndex) {
    refuse('rollout_downgrade_requires_rollback',
      'A downgrade is a rollback plan, not a promotion');
  }
  const approval = normalizeOwnerApproval(ownerReleaseApproval);
  const rehearsal = rollbackRehearsal === null ? null : validateRollbackRehearsal(rollbackRehearsal);
  const rollback = planRollback({ service, stage: from.stage, surface, guide });
  const context = {
    criteria,
    rehearsal: rehearsal?.service === service ? rehearsal : null,
    ownerReleaseApproval: approval
  };

  const stages = [];
  let cumulativeUnmet = [];
  for (let index = fromIndex + 1; index <= toIndex; index += 1) {
    const entry = ROLLOUT_LADDER[index];
    const stageUnmet = entry.requires.filter(requirement =>
      !satisfied(requirementStatus(requirement, context)));
    cumulativeUnmet = [...new Set([...cumulativeUnmet, ...stageUnmet])];
    stages.push(Object.freeze({
      stage: entry.stage,
      access: entry.access,
      verification: entry.verification,
      status: cumulativeUnmet.length === 0 ? 'ready' : 'blocked',
      unmet: Object.freeze([...cumulativeUnmet])
    }));
  }

  const plan = {
    v: RELEASE_VERSION,
    kind: ROLLOUT_PLAN_KIND,
    service,
    surface,
    from: Object.freeze({
      stage: from.stage,
      access: from.access,
      verification: from.verification
    }),
    to: Object.freeze({
      stage: toStage,
      access: stageEntry(toStage).access,
      verification: stageEntry(toStage).verification
    }),
    stages: Object.freeze(stages),
    ready: stages.every(stage => stage.status === 'ready'),
    unmet: Object.freeze([...cumulativeUnmet]),
    rollback,
    ownerReleaseApproval: approval
  };
  return validateRolloutPlan(plan);
}

export function validateRolloutPlan(plan) {
  if (!exactKeys(plan, [
    'v', 'kind', 'service', 'surface', 'from', 'to', 'stages', 'ready', 'unmet',
    'rollback', 'ownerReleaseApproval'
  ])) {
    refuse('invalid_rollout_plan', 'A rollout plan has unexpected or missing fields');
  }
  if (plan.v !== RELEASE_VERSION || plan.kind !== ROLLOUT_PLAN_KIND) {
    refuse('invalid_rollout_plan', 'Unsupported rollout plan version or kind');
  }
  if (!oneOf(plan.service, SERVICE_IDS)) {
    refuse('invalid_rollout_plan', 'A rollout plan names a service the catalogue knows');
  }
  if (!oneOf(plan.from?.stage, ROLLOUT_STAGES) || !oneOf(plan.to?.stage, ROLLOUT_STAGES)) {
    refuse('invalid_rollout_plan', 'A rollout plan names known stages');
  }
  if (ladderIndex(plan.to.stage) <= ladderIndex(plan.from.stage)) {
    refuse('invalid_rollout_plan', 'A rollout plan moves forward on the ladder');
  }
  if (!Array.isArray(plan.stages) ||
      plan.stages.length !== ladderIndex(plan.to.stage) - ladderIndex(plan.from.stage)) {
    refuse('invalid_rollout_plan', 'A rollout plan lists every intermediate stage exactly once');
  }
  for (let index = 0; index < plan.stages.length; index += 1) {
    const stage = plan.stages[index];
    const expected = ROLLOUT_LADDER[ladderIndex(plan.from.stage) + 1 + index];
    if (!isPlainObject(stage) || stage.stage !== expected.stage ||
        stage.access !== expected.access || stage.verification !== expected.verification ||
        !Array.isArray(stage.unmet) ||
        !oneOf(stage.status, ['ready', 'blocked']) ||
        (stage.status === 'ready') !== (stage.unmet.length === 0)) {
      refuse('invalid_rollout_plan', 'A rollout stage does not match the reviewed ladder');
    }
  }
  const ready = plan.stages.every(stage => stage.status === 'ready');
  if (plan.ready !== ready) {
    refuse('invalid_rollout_plan', 'A rollout plan cannot claim readiness its stages do not show');
  }
  if (!Array.isArray(plan.unmet) || new Set(plan.unmet).size !== plan.unmet.length) {
    refuse('invalid_rollout_plan', 'The unmet requirement list is a unique list');
  }
  validateRollbackPlan(plan.rollback);
  if (plan.rollback.service !== plan.service) {
    refuse('invalid_rollout_plan', 'The rollback plan belongs to another service');
  }
  if (plan.ownerReleaseApproval !== null) {
    normalizeOwnerApproval(plan.ownerReleaseApproval);
  }
  assertRedacted(plan, '$rolloutPlan');
  return deepFreeze(plan);
}

export function nextStage(access) {
  const entry = currentStageOf({ access });
  const index = ladderIndex(entry.stage);
  if (index === ROLLOUT_STAGES.length - 1) return null;
  return ROLLOUT_LADDER[index + 1];
}

export function formatRolloutPlan(plan) {
  validateRolloutPlan(plan);
  const lines = [];
  lines.push('# Rollout plan — ' + plan.service);
  lines.push('');
  lines.push('From **' + plan.from.stage + '** to **' + plan.to.stage + '**: ' +
    (plan.ready ? 'ready for review.' : 'blocked.'));
  lines.push('');
  lines.push('| Stage | Access | Verification | Status | Unmet |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const stage of plan.stages) {
    lines.push('| ' + stage.stage + ' | ' + stage.access + ' | ' + stage.verification + ' | ' +
      stage.status + ' | ' + (stage.unmet.join(', ') || '—') + ' |');
  }
  lines.push('');
  lines.push('## Rollback');
  lines.push('');
  for (const step of plan.rollback.steps) lines.push('1. ' + step.action);
  lines.push('');
  lines.push('_A plan is not live evidence. Promotion still needs the recorded orchestration review._');
  lines.push('');
  return lines.join('\n');
}
