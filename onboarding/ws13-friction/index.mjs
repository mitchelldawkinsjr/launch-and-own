// WS13 — friction parity QA, wiring entry point.
//
// Measures the existing ZIP launch against service activation for equivalent
// already-connected accounts: required owner actions, unjustified manual
// actions, manual secrets/identifiers, duplicate data entry, unavoidable
// provider steps and the five-minute target. Everything here is offline: the
// journey is recorded by the caller, and no route, credential or provider call
// belongs to this module.

export {
  CRITERIA,
  DERIVED_SITE_FACTS,
  EVENT_KINDS,
  FRICTION_METHOD_VERSION,
  FRICTION_TARGET_MS,
  JUSTIFIED_MANUAL_CLASSES,
  MANUAL_INPUT_CLASSES,
  MANUAL_PROVIDER_STEPS,
  MEASUREMENT_SOURCES,
  METHOD,
  PROVIDER_STEP_CATEGORIES,
  TRACE_SOURCES,
  VERIFIED_LIVE_KIND
} from './method.mjs';

export {
  FrictionError,
  assertRedacted,
  createFrictionRecorder,
  isFrictionError,
  refuse,
  validateEvent
} from './recorder.mjs';

export { summarizeFriction } from './measure.mjs';

export {
  alreadyConnectedSteps,
  assertBaselineConsistency,
  assertParity,
  compareParity,
  isAlreadyConnectedStep,
  zipBaseline
} from './parity.mjs';

export {
  LIVE_TRACE_KIND,
  LIVE_TRACE_VERSION,
  liveTraceTemplate,
  measureLiveTrace,
  parseLiveTrace
} from './live-trace.mjs';

export {
  FRICTION_REPORT_KIND,
  FRICTION_REPORT_VERSION,
  assertReportRedacted,
  buildFrictionReport,
  formatFrictionReport,
  reportToJson
} from './report.mjs';
