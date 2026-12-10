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
import { planRollout, validateRolloutPlan } from './rollout.mjs';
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
  MATRIX_PROPOSAL_KIND,
  PILOT_REGISTRY_KIND,
  RELEASE_CRITERIA,
  RELEASE_CRITERIA_IDS,
  RELEASE_RECORD_KIND,
  RELEASE_SCOPE_SERVICES,
  RELEASE_STATES,
  RELEASE_VERSION,
  RELEASE_VERDICTS,
  SECURITY_REVIEW_KIND
} from './criteria.mjs';

const CRITERION_STATUSES = Object.freeze(['pass', 'pending', 'fail', 'not_applicable']);
const CONTEXT_SET = new Set(CONTEXT_SERVICES);
const SCOPE_SET = new Set(RELEASE_SCOPE_SERVICES);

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

function matrixCriterion(service, proposals, reviews, matrix) {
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
  try {
    applyMatrixProposal({ proposal, review, matrix });
  } catch (error) {
    return criterion('matrix_review', 'fail', error.code ?? 'matrix_proposal_invalid',
      'The approved proposal cannot be applied to the current release matrix.');
  }
  return criterion('matrix_review', 'pass', 'matrix_review_approved',
    'The orchestration review approved the exact matrix change.');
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
  const baseMatrixDigest = matrixDigest(matrix);

  const records = services.map(serviceId => {
    const catalogue = getService(serviceId);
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
    let plan = null;
    let rolloutCriterion;
    try {
      plan = availability.access === 'public'
        ? null
        : planRollout({
            service: serviceId,
            criteria: planCriteria,
            current: availability,
            target: null,
            guide,
            surface: null
          });
      rolloutCriterion = plan
        ? criterion('rollout_and_rollback', 'pass', 'rollout_plan_ready',
            plan.ready
              ? 'The next promotion is ready for orchestration review.'
              : 'The plan validates; promotion is blocked by: ' + plan.unmet.join(', ') + '.')
        : criterion('rollout_and_rollback', 'pass', 'already_public',
            'No promotion remains; rollback is still available.');
    } catch (error) {
      rolloutCriterion = criterion('rollout_and_rollback', 'fail',
        error.code ?? 'rollout_plan_invalid', 'The rollout plan could not be validated.');
    }
    criteria.push(rolloutCriterion);
    criteria.push(matrixCriterion(serviceId, validatedProposals, validatedReviews, matrix));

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
