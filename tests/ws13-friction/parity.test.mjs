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
    { id: 'svc.approve', kind: 'click', label: 'Approve', atMs: 10_000, index: 3, required: true },
    { id: 'svc.apply', kind: 'click', label: 'Start the run', atMs: atMs, index: 4, required: true }
  ];
}

test('the ZIP baseline is read from WS1 with its measured counts', () => {
  assert.equal(baseline.service, 'zip_launch');
  assert.equal(baseline.counts.requiredClicks, 6);
  assert.equal(baseline.counts.providerApprovals, 3);
  assert.equal(baseline.counts.manualInputs, 5);
  assert.equal(baseline.counts.effort, 14);
  assert.equal(baseline.source, 'src/ws1-baseline/inventory.mjs');
  assert.deepEqual(baseline.providerSteps.map(step => step.category).sort(),
    ['consent', 'consent', 'consent', 'dashboard']);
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
  assert.equal(parity.summary.requiredClicks, 3);
  assert.equal(parity.summary.providerApprovals, 1);
  assert.equal(parity.summary.manualInputs, 1);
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
    ...cleanEvents(),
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
  assert.equal(check.evidence.requiredClicks, 8);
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

test('the ZIP trace must still match the WS1 recorded counts', () => {
  assert.equal(assertBaselineConsistency({
    recorded: baseline.counts,
    measured: { requiredClicks: 6, providerApprovals: 3, manualInputs: 5, effort: 14 }
  }), true);
  assert.throws(() => assertBaselineConsistency({
    recorded: baseline.counts,
    measured: { requiredClicks: 7, providerApprovals: 3, manualInputs: 5, effort: 15 }
  }), error => error instanceof FrictionError && error.code === 'baseline_count_drift');
});

test('the recorder refuses a value smuggled into a provider step reason', () => {
  const recorder = createFrictionRecorder();
  assert.throws(() => recorder.providerStep({
    id: 'svc.step', label: 'Copy id', provider: 'github', category: 'dashboard',
    ownerPerforms: true, reason: 'Installation ' + 'a'.repeat(32)
  }), error => error instanceof FrictionError && error.code === 'event_carries_identifier');
});
