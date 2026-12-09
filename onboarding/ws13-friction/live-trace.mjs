// WS13 — the owner live trace.
//
// A rehearsal measures platform time; it cannot measure a person. The
// five-minute target therefore needs a real trace recorded by an owner (or an
// independent customer) during a pilot. This module defines the only accepted
// shape, validates it with the recorder's own rules, and refuses any trace
// that carries a typed value, credential or raw identifier.
//
// The trace records stable labels, timestamps and the *name* of a fact, never
// what the owner typed. Provider steps carry the time spent on the provider's
// page so that page time can be subtracted and reported separately.

import { SERVICE_IDS } from '../../src/ws2-provisioning/index.mjs';
import { FRICTION_TARGET_MS, TRACE_SOURCES, VERIFIED_LIVE_KIND } from './method.mjs';
import { assertRedacted, refuse, validateEvent } from './recorder.mjs';
import { summarizeFriction } from './measure.mjs';

export const LIVE_TRACE_VERSION = 1;
export const LIVE_TRACE_KIND = 'launch-and-own-friction-trace';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function parseInput(input) {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input);
  } catch (error) {
    refuse('trace_not_json', 'The trace is not valid JSON', { reason: error.message });
  }
}

function requireString(value, field, code = 'invalid_trace') {
  if (typeof value !== 'string' || !value.trim()) {
    refuse(code, 'The trace needs a non-empty ' + field, { field });
  }
  return value.trim();
}

/**
 * Validate one redacted owner trace.
 *
 * @param {object|string} input
 * @returns {Readonly<object>} the validated trace with indexed events
 */
export function parseLiveTrace(input) {
  const raw = parseInput(input);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    refuse('invalid_trace', 'A live trace must be an object');
  }
  if (raw.v !== LIVE_TRACE_VERSION) {
    refuse('unsupported_trace_version',
      'Unsupported trace version: ' + String(raw.v), { expected: LIVE_TRACE_VERSION });
  }
  if (raw.kind !== LIVE_TRACE_KIND) {
    refuse('invalid_trace_kind', 'This is not a Launch & Own friction trace', { kind: raw.kind });
  }
  const service = requireString(raw.service, 'service');
  if (!SERVICE_IDS.includes(service)) {
    refuse('unknown_trace_service', 'Unknown catalogue service: ' + service, { service });
  }
  const label = requireString(raw.label, 'label');
  if (!TRACE_SOURCES.includes(raw.source)) {
    refuse('invalid_trace_source',
      'A live trace source must be owner_live or independent_customer', { source: raw.source });
  }
  const recordedBy = requireString(raw.recordedBy, 'recordedBy');
  const recordedAt = requireString(raw.recordedAt, 'recordedAt');
  if (!ISO_DATE.test(recordedAt) || !Number.isFinite(Date.parse(recordedAt))) {
    refuse('invalid_recorded_at', 'recordedAt must be an ISO-8601 UTC timestamp', { recordedAt });
  }
  if (!Array.isArray(raw.events) || raw.events.length === 0) {
    refuse('empty_trace', 'A live trace needs at least one recorded event');
  }

  let site = null;
  if (raw.site !== undefined) {
    if (!raw.site || typeof raw.site !== 'object') {
      refuse('invalid_trace_site', 'site must be an object with a label');
    }
    site = Object.freeze({ label: requireString(raw.site.label, 'site.label') });
  }

  const events = [];
  let previousAtMs = null;
  for (const [index, event] of raw.events.entries()) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      refuse('invalid_trace_event', 'Each trace event must be an object', { index });
    }
    if (typeof event.atMs !== 'number' || !Number.isFinite(event.atMs) || event.atMs < 0) {
      refuse('invalid_trace_timestamp',
        'Each trace event needs a non-negative atMs', { index, id: event.id });
    }
    if (event.kind === 'system') {
      refuse('system_event_in_trace',
        'A live trace records owner actions; system work is not an owner step', { index });
    }
    if (previousAtMs !== null && event.atMs <= previousAtMs) {
      refuse('trace_timestamps_not_increasing',
        'Owner actions in a live trace must advance in time', {
          index, id: event.id, atMs: event.atMs, previousAtMs
        });
    }
    const validated = validateEvent({ provenance: 'owner-reported', ...event }, {
      atMs: event.atMs,
      index,
      previousAtMs
    });
    previousAtMs = validated.atMs;
    events.push(validated);
  }

  // A live trace must end at the explicit verified-live state. Otherwise the
  // run and verification time would silently fall outside the measurement and
  // a journey that stopped at "Start the run" could look faster than it was.
  const verified = events.filter(event => event.kind === VERIFIED_LIVE_KIND);
  if (verified.length === 0) {
    refuse('trace_missing_verified_live',
      'A live trace needs one explicit verified-live end marker');
  }
  if (verified.length > 1) {
    refuse('trace_multiple_verified_live',
      'A live trace may carry only one verified-live end marker', { count: verified.length });
  }
  if (events.at(-1).kind !== VERIFIED_LIVE_KIND) {
    refuse('trace_verified_not_last',
      'The verified-live end marker must be the last event in the trace');
  }

  const trace = {
    v: LIVE_TRACE_VERSION,
    kind: LIVE_TRACE_KIND,
    service,
    label,
    source: raw.source,
    recordedBy,
    recordedAt,
    site,
    events: Object.freeze(events),
    disclosures: Object.freeze([
      'Owner-supplied trace; the harness validates shape and arithmetic, not the person who recorded it.',
      'Stable labels only: no typed value, credential or provider identifier is accepted.'
    ])
  };
  assertRedacted(trace);
  return Object.freeze(trace);
}

/**
 * Measure a validated owner trace. The five-minute target is measured here,
 * with provider page time subtracted and reported separately.
 *
 * @param {object} trace `parseLiveTrace()` output
 * @param {object} [options]
 * @returns {object} `summarizeFriction()` output
 */
export function measureLiveTrace(trace, {
  knownFacts,
  targetMs = FRICTION_TARGET_MS,
  expectedProviderSteps = null,
  screenAudit = null
} = {}) {
  const parsed = parseLiveTrace(trace);
  const summary = summarizeFriction(parsed.events, {
    service: parsed.service,
    label: parsed.label,
    source: parsed.source,
    ...(knownFacts ? { knownFacts } : {}),
    targetMs,
    platformMs: null,
    expectedProviderSteps,
    screenAudit
  });
  if (!summary.timing.verifiedLive) {
    refuse('trace_missing_verified_live',
      'A live trace must reach the verified-live state; this trace does not record it');
  }
  if (summary.timing.elapsedMs <= 0) {
    refuse('trace_not_measured',
      'A live trace must record elapsed owner time; this trace has none');
  }
  return summary;
}

/**
 * A skeleton a pilot can fill in. It is deliberately empty: an unedited
 * template is not a measurement.
 */
export function liveTraceTemplate({ service = 'analytics', label = 'Visitor insights' } = {}) {
  return Object.freeze({
    v: LIVE_TRACE_VERSION,
    kind: LIVE_TRACE_KIND,
    service,
    label,
    source: 'owner_live',
    recordedBy: '',
    recordedAt: '',
    site: { label: '' },
    events: Object.freeze([
      Object.freeze({
        id: 'add.click',
        kind: 'click',
        label: 'Add ' + label,
        required: true,
        atMs: 0,
        provenance: 'owner-reported'
      }),
      Object.freeze({
        id: 'review.approve',
        kind: 'click',
        label: 'Approve and start',
        required: true,
        atMs: 0,
        provenance: 'owner-reported'
      }),
      Object.freeze({
        id: 'run.start',
        kind: 'click',
        label: 'Start the run',
        required: true,
        atMs: 0,
        provenance: 'owner-reported'
      }),
      Object.freeze({
        id: 'verified.live',
        kind: VERIFIED_LIVE_KIND,
        label: 'Verified live',
        required: true,
        atMs: 0,
        provenance: 'owner-reported'
      })
    ]),
    note:
      'Record stable labels and monotonic atMs only. Never record a typed value, token, ' +
      'email address or provider id. End the trace at the verified-live marker so run and ' +
      'verification time are included. Provider steps carry durationMs for time spent on the ' +
      'provider page; that duration must fit before the next recorded event.'
  });
}
