// WS13 — turn recorded events into measured facts.
//
// Everything here is arithmetic over the recorder's validated events. It never
// infers an owner action that was not recorded and never upgrades a rehearsal
// into an owner-time measurement: the timing block keeps the source and says
// plainly whether the five-minute target was measured or is still pending.

import {
  DERIVED_SITE_FACTS,
  FRICTION_TARGET_MS,
  JUSTIFIED_MANUAL_CLASSES,
  MANUAL_INPUT_CLASSES,
  MEASUREMENT_SOURCES,
  VERIFIED_LIVE_KIND
} from './method.mjs';
import { refuse } from './recorder.mjs';

const count = (items, predicate) => items.filter(predicate).length;

function uniqueFacts(events) {
  const facts = new Map();
  for (const event of events) {
    if (typeof event.fact !== 'string') continue;
    facts.set(event.fact, (facts.get(event.fact) ?? 0) + 1);
  }
  return facts;
}

function normalizeScreenAudit(screenAudit) {
  if (screenAudit === null || screenAudit === undefined) {
    return Object.freeze({ checked: false, screens: 0, violations: Object.freeze([]) });
  }
  const violations = Array.isArray(screenAudit.violations) ? screenAudit.violations : [];
  return Object.freeze({
    checked: true,
    screens: Number.isSafeInteger(screenAudit.screens) ? screenAudit.screens : 0,
    violations: Object.freeze(violations.map(item => Object.freeze({ ...item })))
  });
}

/**
 * Measure one journey.
 *
 * @param {ReadonlyArray<object>} events validated recorder events
 * @param {object} [options]
 * @param {string} [options.service] catalogue service id
 * @param {string} [options.label] owner-facing service label
 * @param {string} [options.source] rehearsal | owner_live | independent_customer
 * @param {ReadonlyArray<string>} [options.knownFacts] facts discovery already knows
 * @param {number} [options.targetMs] the five-minute target
 * @param {number|null} [options.platformMs] measured platform time for a rehearsal
 * @param {{steps?:string[],approvals?:string[]}} [options.expectedProviderSteps]
 * @param {{screens?:number,violations?:Array}} [options.screenAudit]
 * @returns {object}
 */
export function summarizeFriction(events, {
  service = null,
  label = null,
  source = 'rehearsal',
  knownFacts = DERIVED_SITE_FACTS,
  targetMs = FRICTION_TARGET_MS,
  platformMs = null,
  expectedProviderSteps = null,
  screenAudit = null
} = {}) {
  if (!Array.isArray(events) || events.length === 0) {
    refuse('empty_journey', 'A friction measurement needs at least one recorded event');
  }
  if (!MEASUREMENT_SOURCES.includes(source)) {
    refuse('unknown_measurement_source',
      'Unknown measurement source: ' + String(source), { source });
  }
  if (!Number.isFinite(targetMs) || targetMs <= 0) {
    refuse('invalid_target', 'The five-minute target must be a positive number of milliseconds');
  }

  const ordered = [...events].sort((left, right) =>
    (left.atMs - right.atMs) || ((left.index ?? 0) - (right.index ?? 0)));
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index].atMs < ordered[index - 1].atMs) {
      refuse('timestamps_not_monotonic', 'Events are not in non-decreasing time order', {
        id: ordered[index].id
      });
    }
  }

  const required = ordered.filter(event => event.required !== false);
  const requiredClicks = count(required, event => event.kind === 'click');
  const optionalClicks = count(ordered,
    event => event.kind === 'click' && event.required === false);
  const conditionalClicks = count(ordered,
    event => event.kind === 'click' && event.required === false && event.notes === 'conditional');
  const providerApprovals = count(required, event => event.kind === 'provider_approval');
  const manualInputs = count(required, event => event.kind === 'manual_input');
  const optionalManualInputs = count(ordered,
    event => event.kind === 'manual_input' && event.required === false);
  const systemSteps = count(ordered, event => event.kind === 'system');

  const manualEvents = required.filter(event => event.kind === 'manual_input');
  const classCount = Object.fromEntries(MANUAL_INPUT_CLASSES.map(name => [name, 0]));
  for (const event of manualEvents) classCount[event.inputClass] += 1;
  const justified = manualEvents.filter(event =>
    JUSTIFIED_MANUAL_CLASSES.includes(event.inputClass));
  const unjustified = manualEvents.filter(event =>
    !JUSTIFIED_MANUAL_CLASSES.includes(event.inputClass));

  const facts = uniqueFacts(manualEvents);
  const known = new Set(knownFacts);
  const repeatedFacts = [...facts.entries()]
    .filter(([, times]) => times > 1)
    .map(([fact, times]) => Object.freeze({ fact, times }))
    .sort((left, right) => left.fact.localeCompare(right.fact));
  const knownFactEntries = [...facts.keys()]
    .filter(fact => known.has(fact))
    .sort();

  const providerSteps = required
    .filter(event => event.kind === 'provider_step')
    .map(event => Object.freeze({
      id: event.id,
      label: event.label,
      provider: event.provider,
      category: event.category,
      ownerPerforms: event.ownerPerforms !== false,
      reason: event.reason,
      durationMs: event.durationMs ?? 0
    }));
  const approvalSteps = required
    .filter(event => event.kind === 'provider_approval')
    .map(event => Object.freeze({
      id: event.id,
      label: event.label,
      provider: event.provider,
      category: 'consent',
      ownerPerforms: true,
      reason: event.reason ?? 'The owner allows the permission at the provider.',
      durationMs: event.durationMs ?? 0
    }));
  const allProviderSteps = Object.freeze([...approvalSteps, ...providerSteps]);
  const avoidable = allProviderSteps.filter(step => step.ownerPerforms === false);

  const byProvider = {};
  for (const step of allProviderSteps) {
    byProvider[step.provider] = byProvider[step.provider] ?? { approvals: 0, steps: 0 };
    if (step.category === 'consent') byProvider[step.provider].approvals += 1;
    else byProvider[step.provider].steps += 1;
  }

  const expected = expectedProviderSteps
    ? {
        steps: Object.freeze([...(expectedProviderSteps.steps ?? [])].sort()),
        approvals: Object.freeze([...(expectedProviderSteps.approvals ?? [])].sort())
      }
    : null;
  const recordedStepIds = new Set(providerSteps.map(step => step.id));
  const recordedApprovalProviders = new Set(approvalSteps.map(step => step.provider));
  const completeness = expected
    ? {
        checked: true,
        missingSteps: Object.freeze(expected.steps.filter(id => !recordedStepIds.has(id))),
        missingApprovals: Object.freeze(expected.approvals
          .filter(provider => !recordedApprovalProviders.has(provider)))
      }
    : { checked: false, missingSteps: Object.freeze([]), missingApprovals: Object.freeze([]) };

  const verifiedEvents = ordered.filter(event => event.kind === VERIFIED_LIVE_KIND);
  const verifiedAtMs = verifiedEvents.at(-1)?.atMs ?? null;
  const first = ordered[0];
  const last = ordered.at(-1);
  const round = value => Math.round(value * 1000) / 1000;
  // The journey ends at the explicit verified-live marker when one is present.
  // A live trace without it is refused below; a rehearsal may omit it and is
  // measured to its last recorded action.
  const endAtMs = verifiedAtMs ?? last.atMs;
  const elapsedMs = round(endAtMs - first.atMs);
  const providerWaitMs = round(allProviderSteps.reduce(
    (total, step) => total + (Number.isFinite(step.durationMs) ? step.durationMs : 0), 0));
  const measured = source !== 'rehearsal';

  if (measured && verifiedAtMs === null) {
    refuse('trace_missing_verified_live',
      'A live trace needs an explicit verified-live end marker; without it the run and ' +
      'verification time would be left out of the measurement');
  }
  if (measured && verifiedEvents.length > 1) {
    refuse('trace_multiple_verified_live',
      'A live trace may carry only one verified-live end marker',
      { count: verifiedEvents.length });
  }
  if (measured && last.kind !== VERIFIED_LIVE_KIND) {
    refuse('trace_verified_not_last',
      'The verified-live end marker must be the last event in the trace');
  }

  // Provider page time must fit inside the interval it claims to occupy. A
  // duration cannot reach past the next recorded event, and the total provider
  // time must leave some owner-active time inside the measured interval.
  for (const [index, event] of ordered.entries()) {
    if (event.kind !== 'provider_step' && event.kind !== 'provider_approval') continue;
    const duration = Number.isFinite(event.durationMs) ? event.durationMs : 0;
    if (duration <= 0) continue;
    const next = ordered[index + 1];
    if (!next) {
      refuse('provider_duration_exceeds_interval',
        'A provider duration cannot extend past the end of the journey', {
          id: event.id, durationMs: duration
        });
    }
    const intervalMs = round(next.atMs - event.atMs);
    if (duration > intervalMs) {
      refuse('provider_duration_exceeds_interval',
        'A provider duration must fit between its own timestamp and the next event', {
          id: event.id, durationMs: duration, intervalMs, nextId: next.id
        });
    }
  }
  if (measured && providerWaitMs >= elapsedMs) {
    refuse('provider_time_exceeds_elapsed',
      'Provider time must be less than the measured elapsed time', {
        providerWaitMs, elapsedMs
      });
  }
  if (measured && elapsedMs <= 0) {
    refuse('trace_not_measured',
      'A live trace must record elapsed time to the verified-live state');
  }
  const ownerActiveMs = round(Math.max(0, elapsedMs - providerWaitMs));
  const measuredPlatformMs = Number.isFinite(platformMs)
    ? round(platformMs)
    : (measured ? null : elapsedMs);
  const targetStatus = measured
    ? (ownerActiveMs <= targetMs ? 'measured_pass' : 'measured_fail')
    : 'not_measured';
  const withinTarget = measured ? ownerActiveMs <= targetMs : measuredPlatformMs <= targetMs;

  return Object.freeze({
    service,
    label,
    source,
    counts: Object.freeze({
      requiredClicks,
      optionalClicks,
      conditionalClicks,
      providerApprovals,
      manualInputs,
      optionalManualInputs,
      systemSteps,
      ownerActions: requiredClicks + providerApprovals + manualInputs,
      effort: requiredClicks + providerApprovals + manualInputs
    }),
    manual: Object.freeze({
      total: manualInputs,
      byClass: Object.freeze(classCount),
      justified: justified.length,
      unjustified: unjustified.length,
      secrets: classCount.secret,
      identifiers: classCount.identifier,
      reentries: classCount.reentry,
      repeatedFacts: Object.freeze(repeatedFacts),
      knownFactEntries: Object.freeze(knownFactEntries),
      duplicateEntries: repeatedFacts.length + knownFactEntries.length
    }),
    provider: Object.freeze({
      approvals: providerApprovals,
      steps: Object.freeze(providerSteps),
      all: allProviderSteps,
      avoidable: Object.freeze(avoidable),
      byProvider: Object.freeze(byProvider),
      expected,
      completeness: Object.freeze(completeness)
    }),
    timing: Object.freeze({
      source,
      measured,
      elapsedMs,
      providerWaitMs,
      ownerActiveMs,
      verifiedLive: verifiedAtMs !== null,
      verifiedAtMs,
      platformMs: measuredPlatformMs,
      targetMs,
      targetStatus,
      platformWithinTarget: withinTarget,
      startedAtMs: first.atMs,
      finishedAtMs: endAtMs
    }),
    screenAudit: normalizeScreenAudit(screenAudit),
    actions: Object.freeze(ordered.map(event => Object.freeze({ ...event })))
  });
}
