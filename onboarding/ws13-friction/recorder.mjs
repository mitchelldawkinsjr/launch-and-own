// WS13 — the friction recorder.
//
// A recorder is the only way an event enters a measurement. It validates the
// event shape, enforces non-decreasing monotonic timestamps, refuses anything
// that carries a credential or a typed value, and keeps the event list frozen.
// A measurement therefore cannot be quietly embellished after the fact, and a
// redacted trace can be shared without leaking what the owner typed.

import {
  EVENT_KINDS,
  MANUAL_INPUT_CLASSES,
  PROVIDER_STEP_CATEGORIES
} from './method.mjs';

export class FrictionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'FrictionError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

export function isFrictionError(error) {
  return error instanceof FrictionError && typeof error.code === 'string';
}

export function refuse(code, message, details = {}) {
  throw new FrictionError(code, message, details);
}

// Stable labels only. A typed value, sample, token or copied identifier is
// never allowed into an event, so a report or trace cannot leak one.
const FORBIDDEN_KEYS = new Set([
  'value', 'values', 'sample', 'samples', 'input', 'inputs',
  'token', 'tokens', 'secret', 'secrets', 'password', 'credential',
  'credentials', 'authorization', 'cookie', 'apikey', 'api_key', 'jwt',
  'email', 'hostname', 'accountid', 'account_id', 'repositoryid',
  'repository_id', 'projectid', 'project_id', 'installationid', 'installation_id'
]);

const CREDENTIAL_SHAPE =
  /(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:api[_-]?|access[_-]|secret[_-]?)token\s*[:=])/i;
const RAW_ID = /[a-f0-9]{32,}/i;
const EMAIL_SHAPE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const FACT_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const PROVIDER_PATTERN = /^[a-z][a-z0-9-]*$/;

function defaultClock() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Number(process.hrtime.bigint() / 1000n) / 1000;
}

function scanRedacted(value, path, seen) {
  if (value === null || value === undefined) return;
  if (typeof value === 'string') {
    if (CREDENTIAL_SHAPE.test(value)) {
      refuse('event_carries_credential',
        'A friction event may not carry credential-shaped text', { path });
    }
    if (RAW_ID.test(value)) {
      refuse('event_carries_identifier',
        'A friction event may not carry a raw provider identifier', { path });
    }
    if (EMAIL_SHAPE.test(value)) {
      refuse('event_carries_value',
        'A friction event may not carry a typed value such as an email address', { path });
    }
    return;
  }
  if (typeof value !== 'object') return;
  if (seen.has(value)) {
    refuse('event_cyclic', 'A friction event may not contain a cycle', { path });
  }
  seen.add(value);
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase()) &&
        typeof nested === 'string' && nested.trim()) {
      refuse('event_carries_value',
        'A friction event may name a fact but never carry its value', { path: path + '.' + key });
    }
    scanRedacted(nested, path + '.' + key, seen);
  }
  seen.delete(value);
}

/**
 * Refuse any structure that carries a credential, raw provider identifier or
 * typed value. Exported so a live trace can be checked before it is measured.
 */
export function assertRedacted(value) {
  scanRedacted(value, 'value', new Set());
  return true;
}

function normaliseKind(event) {  if (!EVENT_KINDS.includes(event.kind)) {
    refuse('unknown_event_kind',
      'Unknown friction event kind: ' + String(event.kind), { kind: event.kind });
  }
  return event.kind;
}

function assertTimestamp(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    refuse('invalid_timestamp', name + ' must be a non-negative finite number of milliseconds', {
      field: name
    });
  }
}

/**
 * Validate and freeze one event. Exported because a live trace supplies its own
 * timestamps and must pass exactly the same rules as a recorded rehearsal.
 *
 * @param {object} event
 * @param {object} [options]
 * @param {number} [options.atMs] the monotonic timestamp to stamp on the event
 * @param {number} [options.index] position in the journey
 * @param {number} [options.previousAtMs] the previous event's timestamp
 * @returns {Readonly<object>}
 */
export function validateEvent(event, { atMs, index = 0, previousAtMs = null } = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    refuse('invalid_event', 'A friction event must be an object');
  }
  const kind = normaliseKind(event);
  if (typeof event.id !== 'string' || !ID_PATTERN.test(event.id)) {
    refuse('invalid_event_id',
      'A friction event id must be a stable lower-case label', { id: event.id });
  }
  if (typeof event.label !== 'string' || !event.label.trim()) {
    refuse('invalid_event_label', 'A friction event needs an owner-facing label', { id: event.id });
  }
  if (event.required !== undefined && typeof event.required !== 'boolean') {
    refuse('invalid_required_flag', 'required must be a boolean', { id: event.id });
  }
  const required = event.required ?? true;
  const stamped = atMs ?? event.atMs;
  assertTimestamp(stamped, 'atMs');
  if (previousAtMs !== null && stamped < previousAtMs) {
    refuse('timestamps_not_monotonic',
      'Friction events must be recorded in non-decreasing time order', {
        id: event.id, atMs: stamped, previousAtMs
      });
  }
  if (event.durationMs !== undefined) assertTimestamp(event.durationMs, 'durationMs');
  if (event.provenance !== undefined &&
      !['recorded', 'source-derived', 'owner-reported'].includes(event.provenance)) {
    refuse('invalid_provenance', 'Unknown provenance: ' + String(event.provenance), { id: event.id });
  }

  let inputClass = event.inputClass;
  if (kind === 'manual_input') {
    if (!MANUAL_INPUT_CLASSES.includes(inputClass)) {
      refuse('invalid_manual_class',
        'A manual input must declare why the owner supplies it', { id: event.id, inputClass });
    }
  } else if (inputClass !== undefined) {
    refuse('manual_class_on_other_kind',
      'Only a manual_input event may declare an input class', { id: event.id });
  }

  if (inputClass === 'configuration' || inputClass === 'reentry') {
    if (typeof event.fact !== 'string' || !FACT_PATTERN.test(event.fact)) {
      refuse('missing_fact_label',
        'A configuration or re-entry input must name the fact it supplies, never its value',
        { id: event.id });
    }
  }
  if (event.fact !== undefined && (typeof event.fact !== 'string' || !FACT_PATTERN.test(event.fact))) {
    refuse('invalid_fact_label', 'A fact label must be a dotted stable name', { id: event.id });
  }

  if (kind === 'provider_approval' || kind === 'provider_step') {
    if (typeof event.provider !== 'string' || !PROVIDER_PATTERN.test(event.provider)) {
      refuse('missing_provider',
        'A provider step must name its provider', { id: event.id });
    }
  }
  if (kind === 'provider_step') {
    if (!PROVIDER_STEP_CATEGORIES.includes(event.category)) {
      refuse('invalid_provider_category',
        'A provider step must be a consent, installation or dashboard step',
        { id: event.id, category: event.category });
    }
    if (event.ownerPerforms !== undefined && typeof event.ownerPerforms !== 'boolean') {
      refuse('invalid_owner_performs', 'ownerPerforms must be a boolean', { id: event.id });
    }
    if (typeof event.reason !== 'string' || !event.reason.trim()) {
      refuse('missing_provider_reason',
        'A provider step must say why it is unavoidable', { id: event.id });
    }
  }
  if (kind === 'provider_approval' && event.category !== undefined &&
      event.category !== 'consent') {
    refuse('invalid_provider_category',
      'A provider approval is a consent step', { id: event.id });
  }
  if (kind === 'verified_live') {
    if (event.durationMs !== undefined) {
      refuse('invalid_verified_live',
        'The verified-live end marker is an instant, not a duration', { id: event.id });
    }
    if (event.required === false) {
      refuse('invalid_verified_live',
        'The verified-live end marker is required; it cannot be optional', { id: event.id });
    }
  }

  scanRedacted(event, 'event', new Set());

  return Object.freeze({
    id: event.id,
    kind,
    label: event.label.trim(),
    required,
    provenance: event.provenance ?? 'recorded',
    atMs: stamped,
    index,
    ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
    ...(inputClass !== undefined ? { inputClass } : {}),
    ...(event.fact !== undefined ? { fact: event.fact } : {}),
    ...(event.provider !== undefined ? { provider: event.provider } : {}),
    ...(kind === 'provider_approval' ? { category: 'consent' } : {}),
    ...(event.category !== undefined && kind === 'provider_step' ? { category: event.category } : {}),
    ...(event.ownerPerforms !== undefined ? { ownerPerforms: event.ownerPerforms } : {}),
    ...(event.reason !== undefined ? { reason: event.reason } : {}),
    ...(event.notes !== undefined ? { notes: event.notes } : {})
  });
}

/**
 * A recorder for one journey.
 *
 * @param {object} [options]
 * @param {() => number} [options.clock] monotonic milliseconds
 * @param {number} [options.startAt] optional offset for the first event
 * @returns {object}
 */
export function createFrictionRecorder({ clock = defaultClock, startAt = 0 } = {}) {
  if (typeof clock !== 'function') {
    refuse('missing_clock', 'A friction recorder needs a monotonic clock');
  }
  const events = [];
  const ids = new Set();
  const started = Number.isFinite(startAt) && startAt >= 0 ? startAt : 0;
  let lastAtMs = null;

  function record(event) {
    if (ids.has(event?.id)) {
      refuse('duplicate_event_id', 'A friction event id may be recorded once', { id: event.id });
    }
    const atMs = Math.max(started, clock());
    const validated = validateEvent(event, {
      atMs,
      index: events.length,
      previousAtMs: lastAtMs
    });
    events.push(validated);
    ids.add(validated.id);
    lastAtMs = validated.atMs;
    return validated;
  }

  const owner = (event, required) => record({ ...event, required: required ?? event.required ?? true });

  return Object.freeze({
    record,
    click: (event) => owner({ ...event, kind: 'click' }),
    providerApproval: (event) => owner({ ...event, kind: 'provider_approval' }),
    manualInput: (event) => owner({ ...event, kind: 'manual_input' }),
    providerStep: (event) => owner({ ...event, kind: 'provider_step' }),
    system: (event) => record({ ...event, kind: 'system', required: false }),
    verifiedLive: (event) => record({ ...event, kind: 'verified_live', required: true }),
    events: () => Object.freeze([...events]),
    size: () => events.length,
    elapsedMs: () => events.length < 2 ? 0 : events.at(-1).atMs - events[0].atMs,
    lastAtMs: () => lastAtMs
  });
}
