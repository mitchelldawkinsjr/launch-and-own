// WS15 — release readiness tests.
//
// The blocked case uses the real WS13 and WS14 outputs. The acceptance path
// uses a clearly synthetic friction report and synthetic pilot records so the
// gate itself is exercised without pretending a live customer pilot happened.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReleaseRecord,
  formatReleaseReport,
  releaseExitCode,
  releaseToJson,
  validateReleaseRecord
} from '../../onboarding/ws15-release/index.mjs';
import {
  NOW,
  PUBLIC_EVIDENCE,
  acceptance,
  buildInputs,
  disposablePilot,
  independentPilot,
  matrixReview,
  proposal,
  realInputs,
  rehearsalPilot,
  syntheticFriction
} from './support.mjs';

function refuses(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

async function measuredInputs(overrides = {}) {
  const inputs = await realInputs();
  return buildInputs({
    security: inputs.security,
    guides: inputs.guides,
    matrix: inputs.matrix,
    friction: syntheticFriction({ passing: ['domain'] }),
    services: ['domain'],
    ...overrides
  });
}

test('today’s measured inputs block every release-scope service honestly', async () => {
  const inputs = await realInputs();
  const record = buildReleaseRecord(buildInputs({
    friction: inputs.friction,
    security: inputs.security,
    guides: inputs.guides,
    matrix: inputs.matrix
  }));
  assert.equal(record.verdict, 'blocked');
  assert.equal(record.counts.releaseScope, 6);
  assert.equal(record.counts.blocked, 6);
  assert.equal(record.counts.released, 0);
  assert.equal(record.inputs.friction.verdict, 'fail');
  assert.equal(record.inputs.security.verdict, 'passed');
  assert.equal(record.inputs.pilots.live, 0);

  for (const service of record.services.filter(entry => entry.coverage === 'release_scope')) {
    const friction = service.criteria.find(entry => entry.id === 'friction_verified');
    assert.equal(friction.status, 'fail', service.service + ' must not pass friction today');
    assert.equal(service.state, 'blocked');
  }
  const zip = record.services.find(entry => entry.service === 'zip_launch');
  assert.equal(zip.state, 'prerequisites_ready');
  assert.equal(zip.criteria.find(entry => entry.id === 'friction_verified').status, 'pass');
});

test('the real security review is required for every service', async () => {
  const inputs = await realInputs();
  const failed = {
    ...inputs.security,
    verdict: 'failed',
    counts: { ...inputs.security.counts, failed: 1, passed: 47 }
  };
  const record = buildReleaseRecord(buildInputs({
    friction: inputs.friction,
    security: failed,
    guides: inputs.guides,
    matrix: inputs.matrix
  }));
  assert.equal(record.services[0].criteria.find(entry => entry.id === 'security_review').status, 'fail');
  assert.equal(record.verdict, 'blocked');

  const incomplete = buildReleaseRecord(buildInputs({
    friction: inputs.friction,
    security: { ...inputs.security, counts: { probes: 48, passed: 48 } },
    guides: inputs.guides,
    matrix: inputs.matrix
  }));
  const criterion = incomplete.services[0].criteria.find(entry => entry.id === 'security_review');
  assert.equal(criterion.status, 'fail');
  assert.equal(criterion.code, 'security_review_incomplete');
});

test('a missing guide blocks the service even when the security review passes', async () => {
  const record = buildReleaseRecord(await measuredInputs({ guides: [] }));
  assert.equal(record.services[0].state, 'blocked');
  assert.equal(record.services[0].criteria.find(entry => entry.id === 'guide').code, 'guide_missing');
});

test('a guide that lags the recorded availability blocks the service', async () => {
  const inputs = await realInputs();
  const record = buildReleaseRecord(await measuredInputs({
    availabilityByService: { domain: { access: 'hosted_beta', verification: 'owner_live' } }
  }));
  const guide = record.services[0].criteria.find(entry => entry.id === 'guide');
  assert.equal(guide.status, 'fail');
  assert.equal(guide.code, 'guide_availability_drift');
  assert.equal(record.services[0].state, 'blocked');
});

test('a consented disposable pilot is evidence, not independent acceptance', async () => {
  const record = buildReleaseRecord(await measuredInputs({ pilots: [disposablePilot()] }));
  const service = record.services[0];
  assert.equal(service.pilots.disposable.status, 'live_completed');
  assert.equal(service.pilots.independent.status, 'none');
  assert.equal(service.state, 'disposable_pilot_complete');
  assert.notEqual(service.state, 'independent_verified');
  assert.equal(record.verdict, 'partial');
});

test('a rehearsal is reported and never promotes a service', async () => {
  const record = buildReleaseRecord(await measuredInputs({ pilots: [rehearsalPilot()] }));
  const service = record.services[0];
  assert.equal(service.pilots.disposable.status, 'rehearsed');
  assert.equal(service.state, 'prerequisites_ready');
  assert.ok(service.findings.some(finding => finding.code === 'pilot_rehearsal_only'));
});

test('an accepted independent pilot reaches independent verification but not release', async () => {
  const pilot = independentPilot();
  const review = acceptance(pilot);
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [review]
  }));
  const service = record.services[0];
  assert.equal(service.state, 'independent_verified');
  assert.equal(service.criteria.find(entry => entry.id === 'independent_pilot').status, 'pass');
  assert.equal(service.criteria.find(entry => entry.id === 'measured_owner_time').status, 'pass');
  assert.equal(service.criteria.find(entry => entry.id === 'matrix_review').status, 'pending');
  assert.equal(record.verdict, 'partial');
});

test('release never skips the consented disposable pilot', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const matrixProposal = proposal(inputs.matrix);
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [matrixProposal],
    matrixReviews: [matrixReview(matrixProposal)]
  }));
  const service = record.services[0];
  assert.equal(service.criteria.find(entry => entry.id === 'disposable_pilot').status, 'pending');
  assert.notEqual(service.state, 'released');
  assert.notEqual(service.state, 'independent_verified');
  assert.equal(service.state, 'prerequisites_ready');
  assert.equal(record.verdict, 'partial');
});

test('release needs the approved orchestration matrix review', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const review = acceptance(pilot);
  const matrixProposal = proposal(inputs.matrix);
  const approved = matrixReview(matrixProposal);

  const pending = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [review],
    proposals: [matrixProposal]
  }));
  assert.equal(pending.services[0].state, 'independent_verified');
  assert.equal(pending.services[0].criteria.find(entry => entry.id === 'matrix_review').status, 'pending');

  const released = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [review],
    proposals: [matrixProposal],
    matrixReviews: [approved]
  }));
  assert.equal(released.services[0].state, 'released');
  assert.equal(released.verdict, 'released');
  assert.equal(released.counts.released, 1);
  assert.equal(releaseExitCode(released), 0);
});

test('an approved proposal on an unrelated surface or with non-granting access never releases', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();

  const unrelated = proposal(inputs.matrix, { surface: 'unrelated_thing' });
  const unrelatedRecord = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [unrelated],
    matrixReviews: [matrixReview(unrelated)]
  }));
  const unrelatedCriterion = unrelatedRecord.services[0].criteria
    .find(entry => entry.id === 'matrix_review');
  assert.equal(unrelatedCriterion.status, 'fail');
  assert.equal(unrelatedCriterion.code, 'matrix_surface_mismatch');
  assert.notEqual(unrelatedRecord.services[0].state, 'released');
  assert.notEqual(unrelatedRecord.verdict, 'released');

  const nonGranting = proposal(inputs.matrix, {
    target: { implementation: 'in_pr', access: 'not_available', verification: 'not_tested' }
  });
  const nonGrantingRecord = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [nonGranting],
    matrixReviews: [matrixReview(nonGranting)]
  }));
  const nonGrantingCriterion = nonGrantingRecord.services[0].criteria
    .find(entry => entry.id === 'matrix_review');
  assert.equal(nonGrantingCriterion.status, 'fail');
  assert.equal(nonGrantingCriterion.code, 'matrix_access_not_granted');
  assert.notEqual(nonGrantingRecord.services[0].state, 'released');
});

test('an external beta proposal is not released until the rollout ladder and rehearsal are ready', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const external = proposal(inputs.matrix, {
    target: { implementation: 'deployed', access: 'external_beta', verification: 'independent_live' }
  });

  const withoutRehearsal = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [external],
    matrixReviews: [matrixReview(external)]
  }));
  const rollout = withoutRehearsal.services[0].criteria
    .find(entry => entry.id === 'rollout_and_rollback');
  assert.equal(rollout.status, 'pending');
  assert.match(rollout.detail, /rollback_rehearsed/);
  assert.equal(withoutRehearsal.services[0].criteria
    .find(entry => entry.id === 'matrix_review').code, 'matrix_ladder_not_ready');
  assert.notEqual(withoutRehearsal.services[0].state, 'released');

  const withRehearsal = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [external],
    matrixReviews: [matrixReview(external)],
    rollbackRehearsal: { service: 'domain', status: 'rehearsed', evidenceRef: 'rehearsal:domain/2026-12-03' }
  }));
  assert.equal(withRehearsal.services[0].state, 'released');
});

test('one service cannot use another service’s rollback rehearsal', async () => {
  const services = ['domain', 'forms'];
  const { matrix } = await realInputs();
  const independentPilots = services.map(service => independentPilot({ service }));
  const proposals = services.map(service => proposal(matrix, {
    service,
    target: { implementation: 'deployed', access: 'external_beta', verification: 'independent_live' }
  }));
  const inputs = await measuredInputs({
    services,
    friction: syntheticFriction({ passing: services }),
    pilots: [...services.map(service => disposablePilot({ service })), ...independentPilots],
    pilotReviews: independentPilots.map(pilot => acceptance(pilot)),
    proposals,
    matrixReviews: proposals.map(change => matrixReview(change))
  });
  const domainRehearsal = { service: 'domain', status: 'rehearsed', evidenceRef: 'rehearsal:domain/2026-12-03' };
  const oneRehearsal = buildReleaseRecord({ ...inputs, rollbackRehearsal: domainRehearsal });
  assert.equal(oneRehearsal.services[0].state, 'released');
  const forms = oneRehearsal.services[1];
  assert.notEqual(forms.state, 'released');
  assert.deepEqual(forms.rollout.unmet, ['rollback_rehearsed']);
  assert.equal(forms.criteria.find(entry => entry.id === 'matrix_review').code, 'matrix_ladder_not_ready');

  const bothRehearsals = buildReleaseRecord({
    ...inputs,
    rollbackRehearsals: [domainRehearsal, { service: 'forms', status: 'rehearsed', evidenceRef: 'rehearsal:forms/2026-12-03' }]
  });
  assert.equal(bothRehearsals.counts.released, 2);
});

test('public access is not released without the separate owner release approval', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const publicProposal = proposal(inputs.matrix, {
    target: { implementation: 'deployed', access: 'public', verification: 'independent_live' }
  });
  const rehearsal = { service: 'domain', status: 'rehearsed', evidenceRef: 'rehearsal:domain/2026-12-03' };
  const approval = {
    evidence: PUBLIC_EVIDENCE[0],
    approvedAt: NOW,
    proposalDigest: publicProposal.digest
  };

  const withoutApproval = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [publicProposal],
    matrixReviews: [matrixReview(publicProposal)],
    rollbackRehearsal: rehearsal
  }));
  assert.equal(withoutApproval.services[0].criteria
    .find(entry => entry.id === 'matrix_review').code, 'owner_release_approval_missing');
  assert.notEqual(withoutApproval.services[0].state, 'released');

  const withApproval = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [publicProposal],
    matrixReviews: [matrixReview(publicProposal)],
    rollbackRehearsal: rehearsal,
    ownerReleaseApproval: approval
  }));
  assert.equal(withApproval.services[0].state, 'released');
  assert.equal(withApproval.services[0].criteria
    .find(entry => entry.id === 'rollout_and_rollback').status, 'pass');
});

test('a rejected matrix review blocks the service instead of releasing it', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const matrixProposal = proposal(inputs.matrix);
  const rejected = matrixReview(matrixProposal, { decision: 'rejected', publicEvidence: [] });
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [matrixProposal],
    matrixReviews: [rejected]
  }));
  assert.equal(record.services[0].state, 'blocked');
  assert.equal(record.services[0].criteria.find(entry => entry.id === 'matrix_review').code,
    'matrix_review_rejected');
});

test('a stale matrix base is refused rather than applied to the wrong revision', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const matrixProposal = proposal(inputs.matrix);
  const approved = matrixReview(matrixProposal);
  const stale = structuredClone(inputs.matrix);
  stale.surfaces.browser_zip.access = 'not_available';
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [matrixProposal],
    matrixReviews: [approved],
    matrix: stale
  }));
  assert.equal(record.services[0].state, 'blocked');
  assert.equal(record.services[0].criteria.find(entry => entry.id === 'matrix_review').code,
    'matrix_base_stale');
});

test('owner time above five minutes fails acceptance even with a good pilot', async () => {
  const slowEvidence = [
    { kind: 'status', name: 'verification_state', value: 'live_verified' },
    { kind: 'check', name: 'publication_verified', ok: true },
    { kind: 'count', name: 'secret_prompts', value: 0 },
    { kind: 'count', name: 'copied_identifiers', value: 0 },
    { kind: 'count', name: 'duplicate_facts', value: 0 },
    { kind: 'check', name: 'provider_costs_acknowledged', ok: true },
    { kind: 'count', name: 'owner_active_ms', value: 420000 },
    { kind: 'count', name: 'provider_time_ms', value: 60000 }
  ];
  const pilot = independentPilot({ evidence: slowEvidence });
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)]
  }));
  const time = record.services[0].criteria.find(entry => entry.id === 'measured_owner_time');
  assert.equal(time.status, 'fail');
  assert.equal(time.code, 'owner_time_over_target');
  assert.equal(record.services[0].state, 'blocked');
});

test('the release record refuses wrong inputs and leaks nothing', async () => {
  const inputs = await realInputs();
  refuses(() => buildReleaseRecord(buildInputs({ matrix: null, guides: inputs.guides })),
    'invalid_release_matrix');
  refuses(() => buildReleaseRecord(buildInputs({
    matrix: inputs.matrix,
    security: inputs.security,
    friction: { kind: 'not-a-friction-report' }
  })), 'invalid_friction_report');
  refuses(() => buildReleaseRecord(buildInputs({
    matrix: inputs.matrix,
    friction: inputs.friction,
    security: { kind: 'not-a-security-review' }
  })), 'invalid_security_review');

  const pilot = independentPilot();
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [proposal(inputs.matrix)],
    matrixReviews: [matrixReview(proposal(inputs.matrix))]
  }));
  validatesCleanly(record);
});

function validatesCleanly(record) {
  assert.equal(validateReleaseRecord(record), true);
  const json = releaseToJson(record);
  assert.doesNotMatch(json, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  assert.doesNotMatch(json, /https?:\/\//i);
  assert.doesNotMatch(json, /gh[pousr]_[A-Za-z0-9]{8,}/);
}

test('the report states what a release record does not prove', async () => {
  const inputs = await realInputs();
  const pilot = independentPilot();
  const record = buildReleaseRecord(await measuredInputs({
    pilots: [disposablePilot(), pilot],
    pilotReviews: [acceptance(pilot)],
    proposals: [proposal(inputs.matrix)],
    matrixReviews: [matrixReview(proposal(inputs.matrix))]
  }));
  const markdown = formatReleaseReport(record);
  assert.match(markdown, /not general availability/i);
  assert.match(markdown, /orchestration review/i);
  assert.match(markdown, /## Disclosure/);
  assert.match(markdown, /## Services/);
  assert.doesNotMatch(markdown, /https?:\/\//i);
  assert.equal(releaseExitCode(record), 0);
  assert.equal(releaseExitCode({ verdict: 'partial' }), 1);
  assert.equal(releaseExitCode({ verdict: 'blocked' }), 2);
  assert.equal(releaseExitCode(null), 2);
});
