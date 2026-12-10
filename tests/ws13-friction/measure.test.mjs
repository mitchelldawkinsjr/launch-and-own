// WS13 measurement tests.
//
// The recorder and the summariser are the whole basis of every number in the
// report. These tests prove the arithmetic, the classification of justified
// versus unjustified manual actions, the duplicate-fact detection, the
// separation of provider steps, and that a rehearsal can never be reported as
// a measured five-minute pass.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DERIVED_SITE_FACTS,
  FRICTION_TARGET_MS,
  FrictionError,
  createFrictionRecorder,
  summarizeFriction
} from '../../onboarding/ws13-friction/index.mjs';

function fakeClock(values) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

function journeyEvents() {
  return [
    { id: 'svc.add', kind: 'click', label: 'Add Visitor insights' },
    {
      id: 'svc.input.hostname', kind: 'manual_input', label: 'The website address you own',
      inputClass: 'configuration', fact: 'pages_domain.hostname'
    },
    {
      id: 'svc.ack.privacy', kind: 'manual_input', label: 'Acknowledge visitor data',
      inputClass: 'consent', notes: 'acknowledgement'
    },
    { id: 'svc.approve', kind: 'click', label: 'Approve and start' },
    { id: 'svc.apply', kind: 'click', label: 'Start the run' },
    { id: 'svc.verified', kind: 'system', label: 'Provider read-back verified', required: false }
  ];
}

test('the recorder stamps monotonic events and refuses duplicate ids', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([10, 20, 30]) });
  const first = recorder.click({ id: 'svc.add', label: 'Add a service' });
  const second = recorder.click({ id: 'svc.approve', label: 'Approve and start' });
  assert.equal(first.atMs, 10);
  assert.equal(second.atMs, 20);
  assert.equal(first.index, 0);
  assert.equal(second.index, 1);
  assert.throws(
    () => recorder.click({ id: 'svc.add', label: 'Add again' }),
    error => error instanceof FrictionError && error.code === 'duplicate_event_id'
  );
  assert.equal(recorder.events().length, 2);
  assert.equal(recorder.elapsedMs(), 10);
});

test('the recorder refuses a clock that goes backwards', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([50, 40]) });
  recorder.click({ id: 'svc.one', label: 'First' });
  assert.throws(
    () => recorder.click({ id: 'svc.two', label: 'Second' }),
    error => error instanceof FrictionError && error.code === 'timestamps_not_monotonic'
  );
});

test('a manual input must say why the owner supplies it', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([1]) });
  assert.throws(
    () => recorder.manualInput({ id: 'svc.typing', label: 'Type something' }),
    error => error instanceof FrictionError && error.code === 'invalid_manual_class'
  );
  assert.throws(
    () => recorder.manualInput({
      id: 'svc.typing', label: 'Type something', inputClass: 'configuration'
    }),
    error => error instanceof FrictionError && error.code === 'missing_fact_label'
  );
});

test('a friction event can name a fact but never carry its value', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([1, 2, 3, 4, 5]) });
  assert.throws(
    () => recorder.manualInput({
      id: 'svc.secret', label: 'Paste your API token', inputClass: 'secret',
      notes: 'ghp_' + 'a'.repeat(24)
    }),
    error => error instanceof FrictionError && error.code === 'event_carries_credential'
  );
  assert.throws(
    () => recorder.manualInput({
      id: 'svc.email', label: 'Your inbox', inputClass: 'configuration',
      fact: 'email_rule.destination', notes: 'owner@example.com'
    }),
    error => error instanceof FrictionError && error.code === 'event_carries_value'
  );
  assert.throws(
    () => recorder.manualInput({
      id: 'svc.id', label: 'Installation id', inputClass: 'identifier',
      notes: 'f'.repeat(32)
    }),
    error => error instanceof FrictionError && error.code === 'event_carries_identifier'
  );
  assert.throws(
    () => recorder.manualInput({
      id: 'svc.value', label: 'Value', inputClass: 'configuration',
      fact: 'site.name', value: 'Willow Studio'
    }),
    error => error instanceof FrictionError && error.code === 'event_carries_value'
  );
});

test('a rehearsal measures platform time but never claims the owner target', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([0, 5, 10, 15, 20, 25]) });
  for (const event of journeyEvents()) {
    if (event.kind === 'click') recorder.click(event);
    else if (event.kind === 'manual_input') recorder.manualInput(event);
    else recorder.system(event);
  }
  const summary = summarizeFriction(recorder.events(), {
    service: 'analytics',
    label: 'Visitor insights'
  });
  assert.equal(summary.counts.requiredClicks, 3);
  assert.equal(summary.counts.manualInputs, 2);
  assert.equal(summary.counts.providerApprovals, 0);
  assert.equal(summary.counts.effort, 5);
  assert.equal(summary.manual.byClass.consent, 1);
  assert.equal(summary.manual.byClass.configuration, 1);
  assert.equal(summary.manual.unjustified, 0);
  assert.equal(summary.timing.measured, false);
  assert.equal(summary.timing.targetStatus, 'not_measured');
  assert.equal(summary.timing.platformMs, 25);
  assert.equal(summary.timing.platformWithinTarget, true);
});

test('an owner trace measures owner-active time with provider time subtracted', () => {
  const events = [
    { id: 'svc.add', kind: 'click', label: 'Add', atMs: 0, index: 0, required: true },
    {
      id: 'svc.consent.cloudflare', kind: 'provider_approval', label: 'Allow', provider: 'cloudflare',
      category: 'consent', atMs: 10_000, index: 1, required: true, durationMs: 20_000
    },
    { id: 'svc.approve', kind: 'click', label: 'Approve', atMs: 40_000, index: 2, required: true },
    { id: 'svc.verified', kind: 'verified_live', label: 'Verified live', atMs: 50_000, index: 3, required: true }
  ];
  const summary = summarizeFriction(events, {
    service: 'forms', label: 'Contact forms', source: 'owner_live'
  });
  assert.equal(summary.timing.elapsedMs, 50_000);
  assert.equal(summary.timing.providerWaitMs, 20_000);
  assert.equal(summary.timing.ownerActiveMs, 30_000);
  assert.equal(summary.timing.verifiedLive, true);
  assert.equal(summary.timing.targetStatus, 'measured_pass');
  assert.equal(summary.provider.approvals, 1);
  assert.equal(summary.provider.all.length, 1);
  assert.equal(summary.provider.all[0].category, 'consent');
});

test('a live measurement without a verified-live end marker is refused', () => {
  const events = [
    { id: 'svc.add', kind: 'click', label: 'Add', atMs: 0, index: 0, required: true },
    { id: 'svc.approve', kind: 'click', label: 'Approve', atMs: 10_000, index: 1, required: true }
  ];
  assert.throws(() => summarizeFriction(events, {
    service: 'forms', label: 'Contact forms', source: 'owner_live'
  }), error => error instanceof FrictionError && error.code === 'trace_missing_verified_live');
});

test('a provider duration must fit before the next event', () => {
  const events = [
    { id: 'svc.add', kind: 'click', label: 'Add', atMs: 0, index: 0, required: true },
    {
      id: 'svc.consent.cloudflare', kind: 'provider_approval', label: 'Allow', provider: 'cloudflare',
      atMs: 10_000, index: 1, required: true, durationMs: 100_000
    },
    { id: 'svc.verified', kind: 'verified_live', label: 'Verified live', atMs: 20_000, index: 2, required: true }
  ];
  assert.throws(() => summarizeFriction(events, {
    service: 'forms', label: 'Contact forms', source: 'owner_live'
  }), error => error instanceof FrictionError && error.code === 'provider_duration_exceeds_interval');
});

test('provider time at or above the elapsed time is refused', () => {
  const events = [
    { id: 'svc.add', kind: 'click', label: 'Add', atMs: 0, index: 0, required: true },
    {
      id: 'svc.consent.cloudflare', kind: 'provider_approval', label: 'Allow', provider: 'cloudflare',
      atMs: 0, index: 1, required: true, durationMs: 5_000
    },
    { id: 'svc.verified', kind: 'verified_live', label: 'Verified live', atMs: 5_000, index: 2, required: true }
  ];
  assert.throws(() => summarizeFriction(events, {
    service: 'forms', label: 'Contact forms', source: 'owner_live'
  }), error => error instanceof FrictionError && error.code === 'provider_time_exceeds_elapsed');
});

test('a measured journey over five minutes fails the target', () => {
  const events = [
    { id: 'svc.add', kind: 'click', label: 'Add', atMs: 0, index: 0, required: true },
    { id: 'svc.approve', kind: 'click', label: 'Approve', atMs: 310_000, index: 1, required: true },
    { id: 'svc.verified', kind: 'verified_live', label: 'Verified live', atMs: 311_000, index: 2, required: true }
  ];
  const summary = summarizeFriction(events, {
    service: 'forms', label: 'Contact forms', source: 'owner_live'
  });
  assert.equal(summary.timing.targetStatus, 'measured_fail');
  assert.ok(summary.timing.ownerActiveMs > FRICTION_TARGET_MS);
});

test('duplicate data entry is a repeated fact or a fact discovery already knows', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([0, 1, 2, 3]) });
  recorder.manualInput({
    id: 'svc.hostname.one', label: 'Website address', inputClass: 'configuration',
    fact: 'pages_domain.hostname'
  });
  recorder.manualInput({
    id: 'svc.hostname.two', label: 'Website address again', inputClass: 'configuration',
    fact: 'pages_domain.hostname'
  });
  recorder.manualInput({
    id: 'svc.site', label: 'Website name', inputClass: 'configuration', fact: 'site.name'
  });
  recorder.click({ id: 'svc.add', label: 'Add' });
  const summary = summarizeFriction(recorder.events(), {
    service: 'domain',
    label: 'Custom domain',
    knownFacts: DERIVED_SITE_FACTS
  });
  assert.deepEqual(summary.manual.repeatedFacts.map(entry => entry.fact), ['pages_domain.hostname']);
  assert.deepEqual(summary.manual.knownFactEntries, ['site.name']);
  assert.equal(summary.manual.duplicateEntries, 2);
});

test('provider steps stay separate from platform clicks and can be marked avoidable', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([0, 1, 2]) });
  recorder.click({ id: 'svc.add', label: 'Add' });
  recorder.providerStep({
    id: 'dns-tls-completion', label: 'Complete DNS/TLS', provider: 'cloudflare',
    category: 'dashboard', ownerPerforms: true, reason: 'The owner zone stays the owner\'s.'
  });
  recorder.providerStep({
    id: 'svc.copy-id', label: 'Copy an installation id', provider: 'github',
    category: 'dashboard', ownerPerforms: false, reason: 'This could be automated.'
  });
  const summary = summarizeFriction(recorder.events(), {
    service: 'domain', label: 'Custom domain'
  });
  assert.equal(summary.counts.requiredClicks, 1);
  assert.equal(summary.counts.effort, 1);
  assert.equal(summary.provider.steps.length, 2);
  assert.equal(summary.provider.all.length, 2);
  assert.deepEqual(summary.provider.avoidable.map(step => step.id), ['svc.copy-id']);
  assert.deepEqual(summary.provider.byProvider.cloudflare, { approvals: 0, steps: 1 });
});

test('expected provider steps are checked for completeness', () => {
  const recorder = createFrictionRecorder({ clock: fakeClock([0, 1]) });
  recorder.click({ id: 'svc.add', label: 'Add' });
  const summary = summarizeFriction(recorder.events(), {
    service: 'domain',
    label: 'Custom domain',
    expectedProviderSteps: { steps: ['dns-tls-completion'], approvals: ['cloudflare'] }
  });
  assert.equal(summary.provider.completeness.checked, true);
  assert.deepEqual(summary.provider.completeness.missingSteps, ['dns-tls-completion']);
  assert.deepEqual(summary.provider.completeness.missingApprovals, ['cloudflare']);
});

test('an empty journey is refused rather than measured as zero', () => {
  assert.throws(
    () => summarizeFriction([]),
    error => error instanceof FrictionError && error.code === 'empty_journey'
  );
});
