// WS13 parity tests.
//
// The baseline must come from WS1 and the ZIP trace must still match it.
// Every criterion has a failing case here, so a green report means the checks
// can actually fail rather than that they were never wired.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FrictionError,
  assertBaselineConsistency,
  assertParity,
  compareParity,
  createFrictionRecorder,
  summarizeFriction,
  zipBaseline
} from '../../onboarding/ws13-friction/index.mjs';

const baseline = zipBaseline();

function measuredCandidate({
  events,
  source = 'owner_live',
  expectedProviderSteps = { steps: [], approvals: [] },
  knownFacts
}) {
  return summarizeFriction(events, {
    service: 'analytics',
    label: 'Visitor insights',
    source,
    ...(knownFacts ? { knownFacts } : {}),
    expectedProviderSteps
  });
}

function cleanEvents({ atMs = 20_000 } = {}) {
  return [
    { id: 'svc.add', kind: 'click', label: 'Add', atMs: 0, index: 0, required: true },
    {
      id: 'svc.ack', kind: 'manual_input', label: 'Acknowledge', inputClass: 'consent',
      atMs: 5_000, index: 1, required: true
    },
    {
      id: 'svc.consent.cloudflare', kind: 'provider_approval', label: 'Allow', provider: 'cloudflare',
      atMs: 6_000, index: 2, required: true, durationMs: 1_000
    },
    { id: 'svc.approve', kind: 'click', label: 'Approve', atMs: atMs, index: 3, required: true },
    {
      id: 'svc.verified', kind: 'verified_live', label: 'Verified live',
      atMs: atMs + 20_000, index: 4, required: true
    }
  ];
}

test('the ZIP baseline is the already-connected WS1 journey, with first-time context', () => {
  assert.equal(baseline.service, 'zip_launch');
  assert.equal(baseline.accountState, 'already_connected');
  assert.equal(baseline.journey, 'already_connected');
  assert.equal(baseline.derivedFrom, 'first_time_hosted');
  assert.equal(baseline.firstTime.journey, 'first_time_hosted');
  assert.equal(baseline.counts.requiredClicks, 2);
  assert.equal(baseline.counts.providerApprovals, 0);
  assert.equal(baseline.counts.manualInputs, 2);
  assert.equal(baseline.counts.effort, 4);
  assert.equal(baseline.source, 'src/ws1-baseline/inventory.mjs');
  assert.equal(baseline.firstTime.counts.requiredClicks, 6);
  assert.equal(baseline.firstTime.counts.providerApprovals, 3);
  assert.equal(baseline.firstTime.counts.manualInputs, 5);
  assert.equal(baseline.firstTime.counts.effort, 14);
  assert.deepEqual(baseline.providerSteps, []);
  assert.deepEqual(baseline.firstTime.providerSteps.map(step => step.category).sort(),
    ['consent', 'consent', 'consent', 'dashboard']);
  assert.ok(baseline.excludedSteps.some(step => step.id === 'zip.github-oauth'));
  assert.ok(baseline.excludedSteps.some(step => step.id === 'zip.select-account'));
  assert.ok(!baseline.excludedSteps.some(step => step.id === 'zip.upload-preview'));
});

test('a clean measured service journey passes every criterion', () => {
  const candidate = measuredCandidate({
    events: cleanEvents(),
    expectedProviderSteps: { steps: [], approvals: ['cloudflare'] }
  });
  const parity = compareParity({ baseline, candidate });
  assert.equal(parity.verdict, 'pass');
  assert.deepEqual(parity.failed, []);
  assert.deepEqual(parity.pending, []);
  for (const check of parity.checks) assert.equal(check.status, 'pass', check.id);
  assert.equal(parity.summary.requiredClicks, 2);
  assert.equal(parity.summary.providerApprovals, 1);
  assert.equal(parity.summary.manualInputs, 1);
  assert.equal(parity.summary.extraEffort, 0);
});

test('a rehearsal stays pending rather than claiming the five-minute target', () => {
  const candidate = measuredCandidate({
    events: cleanEvents().map(event => ({ ...event, durationMs: undefined })),
    source: 'rehearsal'
  });
  const parity = compareParity({ baseline, candidate });
  assert.equal(parity.verdict, 'pending_measurement');
  assert.deepEqual(parity.pending, ['five_minute_target']);
  assert.equal(parity.checks.find(check => check.id === 'five_minute_target').status, 'pending');
  assert.match(parity.checks.find(check => check.id === 'five_minute_target').detail,
    /cannot stand in for owner time/);
});

test('an unjustified manual action fails parity', () => {
  const events = [
    ...cleanEvents().filter(event => event.kind !== 'provider_approval'),
    {
      id: 'svc.reentry.account', kind: 'manual_input', label: 'Type your account id',
      inputClass: 'reentry', fact: 'account.id', atMs: 21_000, index: 5, required: true
    }
  ];
  const parity = compareParity({ baseline, candidate: measuredCandidate({ events }) });
  assert.equal(parity.verdict, 'fail');
  assert.deepEqual(parity.failed, ['manual_actions_justified', 'no_duplicate_data_entry']);
});

test('a manual secret or copied identifier fails parity', () => {
  const events = [
    ...cleanEvents(),
    {
      id: 'svc.token', kind: 'manual_input', label: 'Paste the Pages token',
      inputClass: 'secret', atMs: 22_000, index: 5, required: true
    },
    {
      id: 'svc.installation', kind: 'manual_input', label: 'Copy the installation id',
      inputClass: 'identifier', atMs: 23_000, index: 6, required: true
    }
  ];
  const parity = compareParity({ baseline, candidate: measuredCandidate({ events }) });
  assert.equal(parity.verdict, 'fail');
  assert.ok(parity.failed.includes('no_manual_secrets_or_ids'));
  const check = parity.checks.find(entry => entry.id === 'no_manual_secrets_or_ids');
  assert.equal(check.evidence.secrets, 1);
  assert.equal(check.evidence.identifiers, 1);
});

test('duplicate data entry fails parity', () => {
  const events = [
    ...cleanEvents(),
    {
      id: 'svc.site.name', kind: 'manual_input', label: 'Website name',
      inputClass: 'configuration', fact: 'site.name', atMs: 24_000, index: 5, required: true
    }
  ];
  const parity = compareParity({
    baseline,
    candidate: measuredCandidate({ events })
  });
  assert.equal(parity.verdict, 'fail');
  const check = parity.checks.find(entry => entry.id === 'no_duplicate_data_entry');
  assert.deepEqual(check.evidence.knownFactEntries, ['site.name']);
});

test('more effort than the ZIP launch fails parity', () => {
  const events = cleanEvents();
  for (let index = 0; index < 5; index += 1) {
    events.push({
      id: 'svc.extra.' + index, kind: 'click', label: 'Extra step',
      atMs: 25_000 + index, index: 5 + index, required: true
    });
  }
  const parity = compareParity({ baseline, candidate: measuredCandidate({ events }) });
  assert.equal(parity.verdict, 'fail');
  const check = parity.checks.find(entry => entry.id === 'effort_within_zip_baseline');
  assert.equal(check.status, 'fail');
  assert.equal(check.evidence.requiredClicks, 7);
  assert.equal(check.evidence.extraClicks, 5);
  assert.equal(check.evidence.extraActions.find(action => action.kind === 'click').justified, false);
});

test('an extra click beyond the connected baseline fails effort instead of passing silently', () => {
  const events = [
    ...cleanEvents(),
    { id: 'svc.extra', kind: 'click', label: 'Extra step', atMs: 30_000, index: 5, required: true }
  ];
  const parity = compareParity({ baseline, candidate: measuredCandidate({ events }) });
  assert.equal(parity.verdict, 'fail');
  assert.ok(parity.failed.includes('effort_within_zip_baseline'));
  const check = parity.checks.find(entry => entry.id === 'effort_within_zip_baseline');
  assert.equal(check.evidence.firstTimeEffort, 14);
  assert.equal(check.evidence.baselineEffort, 4);
  assert.match(check.detail, /extra click/);
});

test('a required click fails the effort check even with a lower total than ZIP launch', () => {
  const events = [
    ...cleanEvents().filter(event => ['click', 'verified_live'].includes(event.kind)),
    { id: 'svc.extra', kind: 'click', label: 'Start run', atMs: 30_000, index: 5, required: true }
  ];
  const parity = compareParity({ baseline, candidate: measuredCandidate({ events }) });
  const check = parity.checks.find(entry => entry.id === 'effort_within_zip_baseline');
  assert.equal(check.evidence.extraEffort, -1);
  assert.equal(check.status, 'fail');
  assert.deepEqual(check.evidence.extraActions.map(({ kind, count, justified }) => ({ kind, count, justified })),
    [{ kind: 'click', count: 1, justified: false }]);
});

test('extra effort that is only justified consent is reported, not treated as a click', () => {
  const events = [
    ...cleanEvents(),
    {
      id: 'svc.extra.consent', kind: 'manual_input', label: 'Acknowledge data use',
      inputClass: 'consent', atMs: 10_000, index: 3, required: true
    }
  ];
  // 2 clicks + 2 manual inputs + 1 provider approval = effort 5: one over the
  // connected baseline, but the extra is the recorded provider consent.
  const parity = compareParity({ baseline, candidate: measuredCandidate({ events }) });
  const check = parity.checks.find(entry => entry.id === 'effort_within_zip_baseline');
  assert.equal(check.status, 'pass');
  assert.equal(check.evidence.extraClicks, 0);
  assert.equal(check.evidence.extraEffort, 1);
  assert.equal(check.evidence.extraActions.find(action => action.kind === 'provider_approval')
    .justified, true);
});

test('a missing expected provider step fails parity', () => {
  const candidate = measuredCandidate({
    events: cleanEvents(),
    expectedProviderSteps: { steps: ['dns-tls-completion'], approvals: ['cloudflare'] }
  });
  const parity = compareParity({ baseline, candidate });
  assert.equal(parity.verdict, 'fail');
  const check = parity.checks.find(entry => entry.id === 'provider_steps_recorded');
  assert.deepEqual(check.evidence.missingSteps, ['dns-tls-completion']);
});

test('assertParity refuses a failure but allows an unmeasured target', () => {
  const failing = compareParity({
    baseline,
    candidate: measuredCandidate({
      events: [
        ...cleanEvents(),
        {
          id: 'svc.token', kind: 'manual_input', label: 'Paste a token',
          inputClass: 'secret', atMs: 22_000, index: 5, required: true
        }
      ]
    })
  });
  assert.throws(() => assertParity(failing),
    error => error instanceof FrictionError && error.code === 'friction_parity_failed');

  const pending = compareParity({
    baseline,
    candidate: measuredCandidate({
      events: cleanEvents().map(event => ({ ...event, durationMs: undefined })),
      source: 'rehearsal'
    })
  });
  assert.equal(assertParity(pending), pending);
  assert.throws(() => assertParity(pending, { allowPending: false }),
    error => error instanceof FrictionError && error.code === 'friction_parity_pending');
});

// The real ZIP trace is re-run and compared in journeys.test.mjs
// (`measureZipLaunchBaseline`). This test keeps the derived baseline pinned
// to the WS1 inventory's recorded counts and proves drift is refused in
// either journey; it does not re-run the trace itself.
test('the derived baseline stays pinned to the WS1 recorded counts and drift is refused', () => {
  const recorded = { connected: baseline.counts, firstTime: baseline.firstTime.counts };
  assert.equal(assertBaselineConsistency({
    recorded,
    measured: {
      connected: { requiredClicks: 2, providerApprovals: 0, manualInputs: 2, effort: 4 },
      firstTime: { requiredClicks: 6, providerApprovals: 3, manualInputs: 5, effort: 14 }
    }
  }), true);
  assert.throws(() => assertBaselineConsistency({
    recorded,
    measured: {
      connected: { requiredClicks: 2, providerApprovals: 0, manualInputs: 2, effort: 4 },
      firstTime: { requiredClicks: 7, providerApprovals: 3, manualInputs: 5, effort: 15 }
    }
  }), error => error instanceof FrictionError && error.code === 'baseline_count_drift');
  assert.throws(() => assertBaselineConsistency({
    recorded,
    measured: {
      connected: { requiredClicks: 3, providerApprovals: 0, manualInputs: 2, effort: 5 },
      firstTime: { requiredClicks: 6, providerApprovals: 3, manualInputs: 5, effort: 14 }
    }
  }), error => error instanceof FrictionError && error.code === 'baseline_count_drift');
});

test('the recorder refuses a value smuggled into a provider step reason', () => {
  const recorder = createFrictionRecorder();
  assert.throws(() => recorder.providerStep({
    id: 'svc.step', label: 'Copy id', provider: 'github', category: 'dashboard',
    ownerPerforms: true, reason: 'Installation ' + 'a'.repeat(32)
  }), error => error instanceof FrictionError && error.code === 'event_carries_identifier');
});
