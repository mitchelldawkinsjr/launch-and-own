// WS15 — per-service release readiness.
//
// One record per catalogue service that combines the measured WS13 friction
// result, the WS14 security review, the generated guide, the consented pilot
// ledger, the rollout/rollback plan and the reviewed matrix change. It is the
// artefact that says, service by service, whether a release is evidenced and
// what is still missing.
//
// It cannot upgrade a pilot: a rehearsal is reported as `rehearsed`, an owner
// disposable run never becomes independent acceptance, and a service is
// `released` only after an orchestration review approved the exact matrix
// change. The record never writes the matrix and never claims general
// availability.

import {
  SERVICE_IDS,
  getService,
  deepFreeze
} from '../../src/ws2-provisioning/index.mjs';
import { refuse } from './errors.mjs';
import {
  exactKeys,
  isPlainObject,
  isoOrRefuse,
  oneOf
} from './guards.mjs';
import { assertRedacted } from './redaction.mjs';
import {
  assertPilotAccepted,
  createPilotRegistry,
  pilotDigest,
  validatePilotAcceptance
} from './pilots.mjs';
import { validateGuide } from './guides.mjs';
import { planRollout, validateRollbackRehearsal, validateRolloutPlan } from './rollout.mjs';
import {
  applyMatrixProposal,
  matrixDigest,
  validateMatrixProposal,
  validateMatrixReview
} from './matrix.mjs';
import {
  CONTEXT_SERVICES,
  DISCLOSURE,
  FIVE_MINUTE_TARGET_MS,
  FRICTION_REPORT_KIND,
  GRANTING_MATRIX_ACCESS,
  MATRIX_PROPOSAL_KIND,
  PILOT_REGISTRY_KIND,
  RELEASE_CRITERIA,
  RELEASE_CRITERIA_IDS,
  RELEASE_RECORD_KIND,
  RELEASE_SCOPE_SERVICES,
  RELEASE_STATES,
  RELEASE_VERSION,
  RELEASE_VERDICTS,
  ROLLOUT_STAGES,
  SECURITY_REVIEW_KIND,
  SERVICE_RELEASE_SURFACE
} from './criteria.mjs';

const CRITERION_STATUSES = Object.freeze(['pass', 'pending', 'fail', 'not_applicable']);
const CONTEXT_SET = new Set(CONTEXT_SERVICES);
const SCOPE_SET = new Set(RELEASE_SCOPE_SERVICES);
const GRANTING_ACCESS = new Set(GRANTING_MATRIX_ACCESS);
const OWNER_APPROVAL_KEYS = Object.freeze([
  'evidenceRef', 'evidence', 'approvedAt', 'proposalDigest'
]);
const EVIDENCE_REF = /^[a-z0-9][a-z0-9._:/-]{2,120}$/i;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

function criterion(id, status, code, detail) {
  if (!RELEASE_CRITERIA_IDS.includes(id)) {
    refuse('unknown_release_criterion', 'Unknown release criterion: ' + String(id));
  }
  if (!CRITERION_STATUSES.includes(status)) {
    refuse('invalid_criterion_status', 'Unknown criterion status: ' + String(status));
  }
  return Object.freeze({
    id,
    label: RELEASE_CRITERIA.find(entry => entry.id === id).label,
    status,
    code,
    detail
  });
}

function frictionCriterion(service, report) {
  if (service === 'zip_launch') {
    return report?.baseline?.counts
      ? criterion('friction_verified', 'pass', 'friction_baseline_measured',
        'The ZIP launch is the measured friction baseline.')
      : criterion('friction_verified', 'pending', 'friction_not_measured',
        'No measured ZIP baseline was supplied.');
  }
  if (service === 'assistant') {
    return criterion('friction_verified', 'pending', 'friction_not_measured',
      'The assistant runs in its own setup wizard and is outside the measured activation-shell journeys.');
  }
  if (!report) {
    return criterion('friction_verified', 'pending', 'friction_not_measured',
      'No WS13 friction report was supplied.');
  }
  const entry = Array.isArray(report.services)
    ? report.services.find(item => item.service === service)
    : null;
  if (!entry) {
    return criterion('friction_verified', 'pending', 'friction_not_measured',
      'WS13 did not measure this service.');
  }
  if (entry.blocked) {
    return criterion('friction_verified', 'fail', 'friction_blocked',
      'Activation is blocked at ' + String(entry.blocked.stage ?? 'approve') +
      ' with ' + String(entry.blocked.reference ?? entry.blocked.code));
  }
  const verdict = entry.parity?.verdict;
  if (verdict === 'pass') {
    return criterion('friction_verified', 'pass', 'friction_passed',
      'WS13 measures the service within the already-connected ZIP baseline.');
  }
  if (verdict === 'pending_measurement') {
    return criterion('friction_verified', 'pending', 'friction_pending_measurement',
      'The action budget passes; the five-minute owner-time measurement is still pending.');
  }
  return criterion('friction_verified', 'fail', 'friction_failed',
    'WS13 measured a failed friction criterion for this service.');
}

function securityCriterion(review) {
  if (!review) {
    return criterion('security_review', 'fail', 'security_review_missing',
      'No WS14 security and resilience review was supplied.');
  }
  if (review.kind !== SECURITY_REVIEW_KIND) {
    return criterion('security_review', 'fail', 'security_review_missing',
      'The supplied security review has the wrong record kind.');
  }
  if (review.verdict === 'passed') {
    const probes = review.counts?.probes;
    const passed = review.counts?.passed;
    const categories = review.counts?.categories;
    const covered = review.counts?.covered;
    if (!Number.isSafeInteger(probes) || probes < 1 || passed !== probes ||
        !Number.isSafeInteger(categories) || categories < 1 || covered !== categories) {
      return criterion('security_review', 'fail', 'security_review_incomplete',
        'The passed review does not show every probe and category covered.');
    }
    return criterion('security_review', 'pass', 'security_review_passed',
      'WS14 passed ' + String(passed) + ' probes across ' + String(categories) + ' categories.');
  }
  return criterion('security_review', 'fail', 'security_review_' + String(review.verdict),
    'WS14 reports the review as ' + String(review.verdict) + '.');
}

function guideCriterion(guide, availability) {
  if (!guide) {
    return criterion('guide', 'fail', 'guide_missing', 'No support and uninstall guide was supplied.');
  }
  try {
    validateGuide(guide);
  } catch (error) {
    return criterion('guide', 'fail', error.code ?? 'invalid_guide',
      'The guide failed its own publication rules.');
  }
  if (guide.availability.access !== availability.access ||
      guide.availability.verification !== availability.verification) {
    return criterion('guide', 'fail', 'guide_availability_drift',
      'The published guide does not match the availability recorded for this service.');
  }
  return criterion('guide', 'pass', 'guide_published',
    'Support and uninstall guide validated from the reviewed catalogue.');
}

function disposableCriterion(summary) {
  const status = summary.disposable.status;
  if (status === 'live_completed') {
    return criterion('disposable_pilot', 'pass', 'disposable_pilot_complete',
      'A consented live owner run on throwaway resources completed.');
  }
  if (status === 'rehearsed') {
    return criterion('disposable_pilot', 'pending', 'pilot_rehearsal_only',
      'Only a rehearsal is recorded; a rehearsal never counts as a pilot.');
  }
  if (status === 'live_abandoned') {
    return criterion('disposable_pilot', 'pending', 'disposable_pilot_abandoned',
      'The live disposable attempt was abandoned.');
  }
  return criterion('disposable_pilot', 'pending', 'disposable_pilot_missing',
    'No consented disposable pilot is recorded.');
}

function independentCriterion(summary, registry, pilotReviews) {
  const status = summary.independent.status;
  if (status === 'accepted') {
    const record = registry.records.find(item => pilotDigest(item) === summary.independent.digest);
    const review = pilotReviews.find(item => item.pilotDigest === summary.independent.digest);
    try {
      assertPilotAccepted(record, review);
    } catch (error) {
      return criterion('independent_pilot', 'fail', error.code ?? 'pilot_evidence_failed',
        'The independent pilot record does not satisfy its acceptance gate.');
    }
    return criterion('independent_pilot', 'pass', 'independent_pilot_accepted',
      'An orchestration review accepted this exact independent customer pilot.');
  }
  if (status === 'completed_pending_review') {
    return criterion('independent_pilot', 'pending', 'independent_pilot_pending_review',
      'An independent pilot completed but no orchestration review accepted it yet.');
  }
  if (status === 'rehearsed') {
    return criterion('independent_pilot', 'pending', 'pilot_rehearsal_only',
      'Only a rehearsal is recorded; a rehearsal never counts as acceptance.');
  }
  if (status === 'live_abandoned') {
    return criterion('independent_pilot', 'pending', 'independent_pilot_abandoned',
      'The independent pilot was abandoned.');
  }
  return criterion('independent_pilot', 'pending', 'independent_pilot_missing',
    'No independent customer pilot is recorded.');
}

function ownerTimeCriterion(summary, independent) {
  if (independent.status !== 'pass') {
    return criterion('measured_owner_time', 'pending', 'owner_time_not_measured',
      'Owner-active time is measured only in an accepted independent pilot.');
  }
  const ms = summary.measured?.ownerActiveMs;
  if (!Number.isSafeInteger(ms) || ms < 0) {
    return criterion('measured_owner_time', 'pending', 'owner_time_not_measured',
      'The accepted pilot carries no owner-active time measurement.');
  }
  if (ms > FIVE_MINUTE_TARGET_MS) {
    return criterion('measured_owner_time', 'fail', 'owner_time_over_target',
      'The accepted pilot measured ' + ms + ' ms of owner-active time, above the five-minute target.');
  }
  return criterion('measured_owner_time', 'pass', 'owner_time_within_target',
    'The accepted pilot measured ' + ms + ' ms of owner-active time.');
}

function ladderStageFor(access) {
  return ROLLOUT_STAGES.includes(access) ? access : 'not_available';
}

/** The exact owner release approval input, with its public link kept apart. */
function normalizeOwnerReleaseApprovalInput(approval) {
  if (approval === null || approval === undefined) return null;
  if (!isPlainObject(approval)) {
    refuse('invalid_owner_release_approval',
      'An owner release approval names its public evidence link, a date and the exact proposal digest');
  }
  const keys = Object.hasOwn(approval, 'evidenceRef')
    ? OWNER_APPROVAL_KEYS
    : OWNER_APPROVAL_KEYS.filter(key => key !== 'evidenceRef');
  if (!exactKeys(approval, keys)) {
    refuse('invalid_owner_release_approval',
      'An owner release approval needs its public evidence link, a date and the exact proposal digest');
  }
  if (typeof approval.evidence !== 'string' ||
      !/^https:\/\/github\.com\/mitchelldawkinsjr\/launch-and-own\/(?:issues|pull)\/\d+(?:#issuecomment-\d+)?$/
        .test(approval.evidence)) {
    refuse('invalid_owner_release_approval',
      'The owner approval names its public product-repo issue or pull-request link');
  }
  isoOrRefuse(approval.approvedAt, 'ownerReleaseApproval.approvedAt');
  if (typeof approval.proposalDigest !== 'string' ||
      !DIGEST_PATTERN.test(approval.proposalDigest)) {
    refuse('invalid_owner_release_approval',
      'The owner approval is bound to the exact proposal digest');
  }
  const evidenceRef = Object.hasOwn(approval, 'evidenceRef')
    ? approval.evidenceRef
    : 'owner-approval:' + approval.proposalDigest.slice(0, 12);
  if (typeof evidenceRef !== 'string' || !EVIDENCE_REF.test(evidenceRef)) {
    refuse('invalid_owner_release_approval', 'The owner approval reference is malformed');
  }
  return Object.freeze({
    evidenceRef,
    evidence: approval.evidence,
    approvedAt: approval.approvedAt,
    proposalDigest: approval.proposalDigest
  });
}

function approvalForPlan(approval) {
  return approval === null
    ? null
    : Object.freeze({ evidenceRef: approval.evidenceRef, approvedAt: approval.approvedAt });
}

function approvalForMatrix(approval) {
  return approval === null
    ? null
    : Object.freeze({
        evidence: approval.evidence,
        approvedAt: approval.approvedAt,
        proposalDigest: approval.proposalDigest
      });
}

/**
 * The matrix criterion is only a release action when the approved proposal is
 * for this service's own surface, actually grants customer access, and the
 * evidence held the release record supports the stage it claims. A public
 * promotion also needs the separate owner release approval copied by
 * `applyMatrixProposal`, never the orchestration review's evidence.
 */
function matrixCriterion({
  service,
  proposals,
  reviews,
  matrix,
  guide,
  planCriteria,
  rollbackRehearsal,
  ownerReleaseApproval
}) {
  const matching = proposals.filter(proposal => proposal.service === service);
  if (matching.length === 0) {
    return criterion('matrix_review', 'pending', 'matrix_update_not_proposed',
      'No release-matrix update is proposed for this service.');
  }
  if (matching.length > 1) {
    return criterion('matrix_review', 'fail', 'duplicate_matrix_proposal',
      'More than one matrix proposal exists for this service; resolve to one exact proposal.');
  }
  const proposal = matching[0];
  const review = reviews.find(item => item.proposalDigest === proposal.digest);
  if (!review) {
    return criterion('matrix_review', 'pending', 'matrix_review_pending',
      'The exact matrix proposal awaits orchestration review.');
  }
  if (review.decision !== 'approved') {
    return criterion('matrix_review', 'fail', 'matrix_review_rejected',
      'The orchestration review rejected this matrix change.');
  }
  const expectedSurface = SERVICE_RELEASE_SURFACE[service] ?? null;
  if (expectedSurface === null || proposal.surface !== expectedSurface) {
    return criterion('matrix_review', 'fail', 'matrix_surface_mismatch',
      'The proposal is for ' + proposal.surface + ', not this service\'s release surface ' +
      String(expectedSurface) + '.');
  }
  if (!GRANTING_ACCESS.has(proposal.after.access)) {
    return criterion('matrix_review', 'fail', 'matrix_access_not_granted',
      'The proposal keeps access at ' + proposal.after.access + '; it does not release the service.');
  }
  if (proposal.after.implementation !== 'deployed') {
    return criterion('matrix_review', 'fail', 'matrix_access_before_deployment',
      'The proposal does not name a deployed implementation.');
  }
  if (proposal.after.access === 'hosted_beta' &&
      !['owner_live', 'independent_live'].includes(proposal.after.verification)) {
    return criterion('matrix_review', 'fail', 'matrix_verification_too_weak',
      'Hosted beta needs owner-live or independent-live evidence.');
  }
  if (['external_beta', 'public'].includes(proposal.after.access) &&
      proposal.after.verification !== 'independent_live') {
    return criterion('matrix_review', 'fail', 'matrix_verification_too_weak',
      'External beta and public need independent-live evidence.');
  }
  const matrixApproval = proposal.after.access === 'public' ? ownerReleaseApproval : null;
  if (proposal.after.access === 'public' && matrixApproval === null) {
    return criterion('matrix_review', 'pending', 'owner_release_approval_missing',
      'Public access awaits the separate, explicit owner release approval.');
  }
  // Evaluate the whole ladder from the bottom, not only from the recorded
  // availability. Otherwise a status input that already claims the target stage
  // could skip the evidence the stage requires.
  let plan;
  try {
    plan = planRollout({
      service,
      criteria: planCriteria,
      current: { access: 'not_available', verification: 'ci_only' },
      target: proposal.after.access,
      guide,
      surface: proposal.surface,
      rollbackRehearsal,
      ownerReleaseApproval: approvalForPlan(matrixApproval)
    });
  } catch (error) {
    return criterion('matrix_review', 'fail', error.code ?? 'rollout_plan_invalid',
      'The release ladder for this proposal could not be validated.');
  }
  if (!plan.ready) {
    return criterion('matrix_review', 'pending', 'matrix_ladder_not_ready',
      'The proposal needs a ready release ladder first: ' + plan.unmet.join(', ') + '.');
  }
  try {
    applyMatrixProposal({
      proposal,
      review,
      matrix,
      ownerReleaseApproval: approvalForMatrix(matrixApproval)
    });
  } catch (error) {
    return criterion('matrix_review', 'fail', error.code ?? 'matrix_proposal_invalid',
      'The approved proposal cannot be applied to the current release matrix.');
  }
  return criterion('matrix_review', 'pass', 'matrix_review_approved',
    'The orchestration review approved the exact matrix change for this service\'s surface.');
}

function availabilityFor(service, availabilityByService) {
  const value = availabilityByService?.[service] ?? {
    access: 'not_available',
    verification: 'ci_only'
  };
  if (!isPlainObject(value) || typeof value.access !== 'string' ||
      typeof value.verification !== 'string') {
    refuse('invalid_availability', 'Availability per service needs an access and verification stage');
  }
  return Object.freeze({ access: value.access, verification: value.verification });
}

function releaseState(criteria) {
  const byId = Object.fromEntries(criteria.map(entry => [entry.id, entry.status]));
  if (criteria.some(entry => entry.status === 'fail')) return 'blocked';
  const ready = id => byId[id] === 'pass' || byId[id] === 'not_applicable';
  // The ladder is cumulative: independent acceptance cannot skip the owner's
  // consented disposable run, the security review, the measured friction, the
  // published guide or the rollout/rollback plan.
  const requirementsMet = RELEASE_CRITERIA
    .filter(entry => entry.scope === 'required')
    .every(entry => ready(entry.id));
  const acceptanceMet = RELEASE_CRITERIA
    .filter(entry => entry.scope === 'acceptance')
    .every(entry => ready(entry.id));
  if (requirementsMet && acceptanceMet) {
    return ready('matrix_review') ? 'released' : 'independent_verified';
  }
  if (ready('disposable_pilot')) return 'disposable_pilot_complete';
  return 'prerequisites_ready';
}

/**
 * Build the release readiness record. Throws `ReleaseError` on malformed,
 * leaking or inconsistent input; returns a redacted, frozen record.
 */
export function buildReleaseRecord({
  generatedAt,
  friction = null,
  security = null,
  pilots = [],
  pilotReviews = [],
  guides = [],
  matrix,
  availabilityByService = {},
  proposals = [],
  matrixReviews = [],
  rollbackRehearsal = null,
  rollbackRehearsals = [],
  ownerReleaseApproval = null,
  services = SERVICE_IDS
} = {}) {
  isoOrRefuse(generatedAt, 'generatedAt');
  if (friction !== null && friction.kind !== FRICTION_REPORT_KIND) {
    refuse('invalid_friction_report', 'The friction input is not a WS13 parity report');
  }
  if (security !== null && security.kind !== SECURITY_REVIEW_KIND) {
    refuse('invalid_security_review', 'The security input is not a WS14 review record');
  }
  if (!isPlainObject(matrix) || !isPlainObject(matrix.surfaces)) {
    refuse('invalid_release_matrix', 'A release record needs the current release matrix');
  }
  if (!Array.isArray(services) || services.length === 0 ||
      services.some(service => !SERVICE_IDS.includes(service))) {
    refuse('invalid_release_services', 'A release record names catalogue services');
  }
  const registry = Array.isArray(pilots) && pilots.kind === PILOT_REGISTRY_KIND
    ? pilots
    : createPilotRegistry(pilots);
  const reviews = pilotReviews.map(validatePilotAcceptance);
  const validatedGuides = guides.map(validateGuide);
  const validatedProposals = proposals.map(validateMatrixProposal);
  const validatedReviews = matrixReviews.map(validateMatrixReview);
  if (!Array.isArray(rollbackRehearsals)) {
    refuse('invalid_rollback_rehearsal', 'Rollback rehearsals must be a list of service evidence records');
  }
  const rehearsalsByService = new Map();
  const rehearsals = rollbackRehearsal === null
    ? rollbackRehearsals : [...rollbackRehearsals, rollbackRehearsal];
  for (const rehearsal of rehearsals) {
    const validated = validateRollbackRehearsal(rehearsal);
    if (rehearsalsByService.has(validated.service)) {
      refuse('duplicate_rollback_rehearsal', 'Provide one rollback rehearsal for ' + validated.service);
    }
    rehearsalsByService.set(validated.service, validated);
  }
  const validatedOwnerApproval = normalizeOwnerReleaseApprovalInput(ownerReleaseApproval);
  const baseMatrixDigest = matrixDigest(matrix);

  const records = services.map(serviceId => {
    const catalogue = getService(serviceId);
    const serviceRehearsal = rehearsalsByService.get(serviceId) ?? null;
    const availability = availabilityFor(serviceId, availabilityByService);
    const guide = validatedGuides.find(item => item.service === serviceId) ?? null;
    const summary = registry.summary(serviceId, reviews);

    const criteria = [
      securityCriterion(security),
      frictionCriterion(serviceId, friction),
      guideCriterion(guide, availability),
      disposableCriterion(summary),
      independentCriterion(summary, registry, reviews),
      ownerTimeCriterion(summary, { status: 'pending' })
    ];
    // Recompute owner time with the real independent criterion so a failed
    // acceptance cannot leave a passing time behind.
    const independent = criteria.find(entry => entry.id === 'independent_pilot');
    criteria[criteria.length - 1] = ownerTimeCriterion(summary, independent);

    const planCriteria = Object.fromEntries(criteria
      .filter(entry => entry.id !== 'rollout_and_rollback')
      .map(entry => [entry.id, entry.status]));
    const currentStage = ladderStageFor(availability.access);
    const currentIndex = ROLLOUT_STAGES.indexOf(currentStage);
    const serviceProposals = validatedProposals.filter(proposal =>
      proposal.service === serviceId);
    const proposedTarget = serviceProposals.length === 1 &&
        GRANTING_ACCESS.has(serviceProposals[0].after.access)
      ? serviceProposals[0].after.access
      : null;
    // Promote to the proposed access stage when the proposal asks for one;
    // otherwise plan the next rung. The ladder is evaluated cumulatively, so a
    // proposal cannot skip the disposable pilot, independent acceptance or the
    // public owner approval.
    const ladderTarget = proposedTarget !== null &&
        ROLLOUT_STAGES.indexOf(proposedTarget) > currentIndex
      ? proposedTarget
      : (currentStage === 'public' ? null : ROLLOUT_STAGES[currentIndex + 1] ?? null);
    let plan = null;
    let rolloutCriterion;
    try {
      plan = ladderTarget === null
        ? null
        : planRollout({
            service: serviceId,
            criteria: planCriteria,
            current: { access: currentStage, verification: availability.verification },
            target: ladderTarget,
            guide,
            surface: serviceProposals.length === 1 ? serviceProposals[0].surface : null,
            rollbackRehearsal: serviceRehearsal,
            ownerReleaseApproval: approvalForPlan(validatedOwnerApproval)
          });
      if (plan === null) {
        rolloutCriterion = criterion('rollout_and_rollback', 'pass', 'already_public',
          'No promotion remains; rollback is still available.');
      } else if (plan.ready) {
        rolloutCriterion = criterion('rollout_and_rollback', 'pass', 'rollout_plan_ready',
          'The ' + plan.to.stage + ' promotion is ready for orchestration review.');
      } else {
        rolloutCriterion = criterion('rollout_and_rollback', 'pending', 'rollout_plan_blocked',
          'The ' + plan.to.stage + ' promotion is blocked by: ' + plan.unmet.join(', ') + '.');
      }
    } catch (error) {
      rolloutCriterion = criterion('rollout_and_rollback', 'fail',
        error.code ?? 'rollout_plan_invalid', 'The rollout plan could not be validated.');
    }
    criteria.push(rolloutCriterion);
    criteria.push(matrixCriterion({
      service: serviceId,
      proposals: validatedProposals,
      reviews: validatedReviews,
      matrix,
      guide,
      planCriteria,
      rollbackRehearsal: serviceRehearsal,
      ownerReleaseApproval: validatedOwnerApproval
    }));

    const state = releaseState(criteria);
    if (!RELEASE_STATES.includes(state)) {
      refuse('invalid_release_state', 'Unknown release state: ' + state);
    }
    const findings = criteria
      .filter(entry => entry.status === 'fail' || entry.status === 'pending')
      .map(entry => Object.freeze({
        code: entry.code,
        criterion: entry.id,
        status: entry.status,
        detail: entry.detail
      }));
    const coverage = SCOPE_SET.has(serviceId)
      ? 'release_scope'
      : (CONTEXT_SET.has(serviceId) ? 'context' : 'unknown');
    if (coverage === 'context') {
      findings.push(Object.freeze({
        code: 'outside_release_scope',
        criterion: 'coverage',
        status: 'pending',
        detail: serviceId === 'zip_launch'
          ? 'The ZIP launch is the measured baseline; it is not an M4 service activation.'
          : 'The assistant runs in its own setup wizard and is governed by its own release-matrix surface.'
      }));
    }

    return Object.freeze({
      service: serviceId,
      label: catalogue.label,
      coverage,
      availability,
      state,
      criteria: Object.freeze(criteria),
      pilots: summary,
      rollout: plan,
      matrix: Object.freeze({
        digest: baseMatrixDigest,
        proposals: validatedProposals.filter(proposal => proposal.service === serviceId).length,
        reviewed: criteria.find(entry => entry.id === 'matrix_review').status === 'pass'
      }),
      findings: Object.freeze(findings)
    });
  });

  const scope = records.filter(record => record.coverage === 'release_scope');
  const released = scope.filter(record => record.state === 'released').length;
  const blocked = scope.filter(record => record.state === 'blocked').length;
  const verdict = released === scope.length
    ? 'released'
    : (blocked === scope.length ? 'blocked' : 'partial');
  if (!RELEASE_VERDICTS.includes(verdict)) {
    refuse('invalid_release_verdict', 'Unknown release verdict: ' + verdict);
  }

  const record = {
    v: RELEASE_VERSION,
    kind: RELEASE_RECORD_KIND,
    generatedAt,
    verdict,
    counts: Object.freeze({
      services: records.length,
      releaseScope: scope.length,
      blocked,
      prerequisites_ready: scope.filter(entry => entry.state === 'prerequisites_ready').length,
      disposable_pilot_complete: scope.filter(entry => entry.state === 'disposable_pilot_complete').length,
      independent_verified: scope.filter(entry => entry.state === 'independent_verified').length,
      released
    }),
    services: Object.freeze(records),
    inputs: Object.freeze({
      friction: friction
        ? Object.freeze({
            verdict: friction.verdicts?.overall ?? null,
            generatedAt: friction.generatedAt ?? null
          })
        : null,
      security: security
        ? Object.freeze({
            verdict: security.verdict,
            probes: security.counts?.probes ?? null,
            generatedAt: security.generatedAt ?? null
          })
        : null,
      guides: Object.freeze({
        count: validatedGuides.length,
        destructive: validatedGuides.filter(guide => guide.uninstall.destructive).length
      }),
      pilots: Object.freeze({
        records: registry.counts.total,
        live: registry.counts.live,
        rehearsal: registry.counts.rehearsal
      }),
      matrix: Object.freeze({
        digest: baseMatrixDigest,
        surfaces: Object.keys(matrix.surfaces).length,
        proposals: validatedProposals.length,
        reviews: validatedReviews.length
      })
    }),
    disclosure: DISCLOSURE
  };
  assertRedacted(record, '$release');
  return deepFreeze(record);
}

export function validateReleaseRecord(record) {
  if (!isPlainObject(record) || record.kind !== RELEASE_RECORD_KIND ||
      record.v !== RELEASE_VERSION) {
    refuse('invalid_release_record', 'A release record is required');
  }
  if (!Array.isArray(record.services) || record.services.length === 0) {
    refuse('invalid_release_record', 'A release record lists services');
  }
  if (!oneOf(record.verdict, RELEASE_VERDICTS)) {
    refuse('invalid_release_record', 'A release record names a known verdict');
  }
  for (const entry of record.services) {
    if (!oneOf(entry.state, RELEASE_STATES)) {
      refuse('invalid_release_record', 'A service names a known release state');
    }
    if (!Array.isArray(entry.criteria) ||
        RELEASE_CRITERIA_IDS.some(id => !entry.criteria.some(item => item.id === id))) {
      refuse('invalid_release_record', 'Every service carries the full criterion list');
    }
    if (entry.rollout !== null) validateRolloutPlan(entry.rollout);
  }
  assertRedacted(record, '$release');
  return true;
}

export function releaseExitCode(record) {
  if (!record || typeof record.verdict !== 'string') return 2;
  if (record.verdict === 'released') return 0;
  return record.verdict === 'partial' ? 1 : 2;
}

/**
 * A reversible release index for the CLI and the report: the exact service
 * asks a caller to include. Kept as a helper so a future wiring change cannot
 * accidentally widen the release scope.
 */
export function releaseScope() {
  return Object.freeze({
    release: Object.freeze([...RELEASE_SCOPE_SERVICES]),
    context: Object.freeze([...CONTEXT_SERVICES]),
    matrixDigestOf: matrixDigest
  });
}

export { MATRIX_PROPOSAL_KIND };
