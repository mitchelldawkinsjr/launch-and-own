// WS13 live-trace tests.
//
// Only a validated owner trace can move the five-minute target. These tests
// prove the trace is redacted, monotonic and real (non-zero elapsed), that
// provider page time is subtracted, and that the CLI measures a trace file
// end to end.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  FrictionError,
  LIVE_TRACE_KIND,
  compareParity,
  liveTraceTemplate,
  measureLiveTrace,
  parseLiveTrace,
  zipBaseline
} from '../../onboarding/ws13-friction/index.mjs';
import { runFrictionQa } from '../../onboarding/ws13-friction/cli.mjs';

const TRACE = {
  v: 1,
  kind: LIVE_TRACE_KIND,
  service: 'analytics',
  label: 'Visitor insights',
  source: 'owner_live',
  recordedBy: 'owner pilot',
  recordedAt: '2026-12-09T10:00:00.000Z',
  site: { label: 'Willow Studio' },
  events: [
    { id: 'add.click', kind: 'click', label: 'Add Visitor insights', required: true, atMs: 0 },
    {
      id: 'analytics.ack', kind: 'manual_input', label: 'Acknowledge visitor data',
      inputClass: 'consent', required: true, atMs: 20_000
    },
    { id: 'review.approve', kind: 'click', label: 'Approve and start', required: true, atMs: 80_000 },
    { id: 'verified.live', kind: 'verified_live', label: 'Verified live', required: true, atMs: 120_000 }
  ]
};

const PROVIDER_TRACE = {
  ...TRACE,
  service: 'forms',
  label: 'Contact forms',
  events: [
    TRACE.events[0],
    TRACE.events[1],
    {
      id: 'provider.consent', kind: 'provider_approval', label: 'Allow in Cloudflare',
      provider: 'cloudflare', required: true, atMs: 30_000, durationMs: 20_000
    },
    { id: 'review.recheck', kind: 'click', label: 'I allowed it — check again', required: true, atMs: 60_000 },
    { id: 'review.approve', kind: 'click', label: 'Approve and start', required: true, atMs: 80_000 },
    { id: 'run.start', kind: 'click', label: 'Start the run', required: true, atMs: 110_000 },
    { id: 'verified.live', kind: 'verified_live', label: 'Verified live', required: true, atMs: 130_000 }
  ]
};

test('a valid owner trace runs to verified live and measures owner-active time', () => {
  const trace = parseLiveTrace(TRACE);
  assert.equal(trace.kind, LIVE_TRACE_KIND);
  assert.equal(trace.events.length, 4);
  assert.equal(trace.events.at(-1).kind, 'verified_live');
  const summary = measureLiveTrace(trace);
  assert.equal(summary.source, 'owner_live');
  assert.equal(summary.timing.elapsedMs, 120_000);
  assert.equal(summary.timing.providerWaitMs, 0);
  assert.equal(summary.timing.ownerActiveMs, 120_000);
  assert.equal(summary.timing.verifiedLive, true);
  assert.equal(summary.timing.targetStatus, 'measured_pass');
  assert.equal(summary.provider.all.length, 0);
  assert.equal(compareParity({
    baseline: zipBaseline(),
    candidate: summary
  }).verdict, 'pending_measurement');
  const parity = compareParity({
    baseline: zipBaseline(),
    candidate: summary,
    targetMs: 300_000
  });
  assert.equal(parity.checks.find(check => check.id === 'provider_steps_recorded').status, 'pending');

  const expected = measureLiveTrace(trace, {
    expectedProviderSteps: { steps: [], approvals: [] }
  });
  assert.equal(compareParity({ baseline: zipBaseline(), candidate: expected }).verdict, 'pass');
});

test('a trace subtracts provider page time only when it fits the timeline', () => {
  const summary = measureLiveTrace(parseLiveTrace(PROVIDER_TRACE));
  assert.equal(summary.timing.elapsedMs, 130_000);
  assert.equal(summary.timing.providerWaitMs, 20_000);
  assert.equal(summary.timing.ownerActiveMs, 110_000);
  assert.equal(summary.timing.targetStatus, 'measured_pass');
  assert.equal(summary.provider.all[0].provider, 'cloudflare');
  assert.equal(summary.provider.all[0].durationMs, 20_000);
  // The forms journey has one extra click and an incremental consent, so its
  // effort criterion fails even though the five-minute timing is measured.
  assert.equal(compareParity({
    baseline: zipBaseline(),
    candidate: summary,
    targetMs: 300_000
  }).verdict, 'fail');
});

test('a trace over five minutes fails the target and parity', () => {
  const trace = parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      { id: 'run.start', kind: 'click', label: 'Start the run', required: true, atMs: 360_000 },
      { id: 'verified.live', kind: 'verified_live', label: 'Verified live', required: true, atMs: 361_000 }
    ]
  });
  const summary = measureLiveTrace(trace);
  assert.equal(summary.timing.targetStatus, 'measured_fail');
  assert.equal(compareParity({ baseline: zipBaseline(), candidate: summary }).verdict, 'fail');
});

test('an unedited template is not a measurement', () => {
  assert.throws(() => parseLiveTrace(liveTraceTemplate()),
    error => error instanceof FrictionError && error.code === 'invalid_trace');
});

test('a trace must name who recorded it and a real service', () => {
  assert.throws(() => parseLiveTrace({ ...TRACE, recordedBy: '' }),
    error => error instanceof FrictionError && error.code === 'invalid_trace');
  assert.throws(() => parseLiveTrace({ ...TRACE, service: 'not_a_service' }),
    error => error instanceof FrictionError && error.code === 'unknown_trace_service');
  assert.throws(() => parseLiveTrace({ ...TRACE, source: 'rehearsal' }),
    error => error instanceof FrictionError && error.code === 'invalid_trace_source');
  assert.throws(() => parseLiveTrace({ ...TRACE, recordedAt: 'yesterday' }),
    error => error instanceof FrictionError && error.code === 'invalid_recorded_at');
});

test('a trace cannot carry a typed value, credential or raw identifier', () => {
  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      {
        id: 'run.start', kind: 'click', label: 'Paste token ghp_' + 'a'.repeat(24),
        required: true, atMs: 10_000
      }
    ]
  }), error => error instanceof FrictionError && error.code === 'event_carries_credential');

  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      {
        id: 'run.start', kind: 'click', label: 'owner@example.com',
        required: true, atMs: 10_000
      }
    ]
  }), error => error instanceof FrictionError && error.code === 'event_carries_value');
});

test('trace timestamps must advance and the trace must reach verified live', () => {
  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      { id: 'run.start', kind: 'click', label: 'Start', required: true, atMs: 0 }
    ]
  }), error => error instanceof FrictionError && error.code === 'trace_timestamps_not_increasing');

  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [{ id: 'add.click', kind: 'click', label: 'Add', required: true, atMs: 5 }]
  }), error => error instanceof FrictionError && error.code === 'trace_missing_verified_live');

  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      { id: 'verified.live', kind: 'verified_live', label: 'Verified live', required: true, atMs: 10_000 },
      { id: 'run.start', kind: 'click', label: 'Start', required: true, atMs: 20_000 }
    ]
  }), error => error instanceof FrictionError && error.code === 'trace_verified_not_last');

  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      { id: 'verified.one.live', kind: 'verified_live', label: 'Verified live', required: true, atMs: 10_000 },
      { id: 'verified.two.live', kind: 'verified_live', label: 'Verified live again', required: true, atMs: 20_000 }
    ]
  }), error => error instanceof FrictionError && error.code === 'trace_multiple_verified_live');
});

test('a trace records owner actions, not background system work', () => {
  assert.throws(() => parseLiveTrace({
    ...TRACE,
    events: [
      TRACE.events[0],
      { id: 'run.verify', kind: 'system', label: 'Verify', required: false, atMs: 10_000 }
    ]
  }), error => error instanceof FrictionError && error.code === 'system_event_in_trace');
});

test('the CLI measures a trace file end to end', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws13-trace-'));
  const path = join(directory, 'owner-trace.json');
  writeFileSync(path, JSON.stringify(TRACE));

  const printed = [];
  const result = runFrictionQa(['--trace', path], {
    write: text => printed.push(text),
    now: () => new Date('2026-12-09T12:00:00.000Z')
  });
  assert.equal(result.exitCode, 0);
  assert.match(result.output, /# WS13 friction parity report/);
  assert.match(result.output, /measured pass/);
  assert.match(result.output, /Overall verdict: \*\*pass\*\*/);
  assert.equal(printed.length, 1);
});

test('the CLI prints a template and refuses an unedited one', () => {
  const template = runFrictionQa(['--template']);
  assert.equal(template.exitCode, 0);
  const parsed = JSON.parse(template.output);
  assert.equal(parsed.kind, LIVE_TRACE_KIND);
  assert.equal(parsed.events.length, 4);
  assert.equal(parsed.events.at(-1).kind, 'verified_live');
  assert.equal(parsed.recordedBy, '');

  const directory = mkdtempSync(join(tmpdir(), 'ws13-template-'));
  const path = join(directory, 'template.json');
  writeFileSync(path, template.output);
  assert.throws(() => runFrictionQa(['--trace', path]),
    error => error instanceof FrictionError && error.code === 'invalid_trace');
});

test('the CLI reports an extra start click in JSON even when the five-minute target passes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws13-json-'));
  const path = join(directory, 'owner-trace.json');
  const events = [
    ...TRACE.events.slice(0, -1),
    { id: 'run.start', kind: 'click', label: 'Start the run', required: true, atMs: 110_000 },
    TRACE.events.at(-1)
  ];
  writeFileSync(path, JSON.stringify({ ...TRACE, events }));
  const result = runFrictionQa(['--trace', path, '--json']);
  const report = JSON.parse(result.output);
  assert.equal(report.kind, 'launch-and-own-friction-parity-report');
  assert.equal(result.exitCode, 1);
  assert.equal(report.verdicts.fail, 1);
  assert.equal(report.services[0].timing.targetStatus, 'measured_pass');
  assert.equal(report.services[0].parity.summary.extraEffort, 0);
  assert.equal(report.services[0].parity.summary.extraClicks, 1);
});

test('the CLI explains itself when no trace is supplied', () => {
  const result = runFrictionQa([]);
  assert.equal(result.exitCode, 1);
  assert.match(result.output, /--trace/);
});
