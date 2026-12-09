// WS13 — the friction parity report.
//
// One redacted artefact that states the measured baseline, the measured
// service journeys, every criterion with its exact numbers, the provider steps
// that stay with the owner, and the honest status of the five-minute target.
// It never upgrades a rehearsal into an owner-time measurement and never
// changes release availability.

import { CRITERIA, FRICTION_METHOD_VERSION, FRICTION_TARGET_MS, METHOD } from './method.mjs';
import { assertRedacted, refuse } from './recorder.mjs';

export const FRICTION_REPORT_VERSION = 1;
export const FRICTION_REPORT_KIND = 'launch-and-own-friction-parity-report';

const VERDICTS = ['pass', 'pending_measurement', 'fail'];

const DISCLOSURES = Object.freeze([
  'Action counts are measured from the same journeys the owner runs; they are not estimates.',
  'A rehearsal measures platform time only. Owner think time and provider page time require an owner live trace.',
  'The five-minute target is measured, not promised; an unmeasured rehearsal reports pending_measurement.',
  'Live availability is unchanged: the release matrix still governs every service.',
  'No credential, typed value, email address or provider identifier is recorded; traces carry stable labels only.',
  'The ZIP launch and the customer-owned assistant are separate surfaces; the assistant runs in its own setup wizard and is not measured as an activation-shell journey.',
  'This is contract evidence, not independent customer acceptance.'
]);

function isoOrRefuse(value, field) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    refuse('invalid_report_timestamp', field + ' must be an ISO-8601 timestamp', { field });
  }
  return value;
}

/**
 * @param {object} input
 * @param {{baseline:object, measurement:object}} input.zip
 * @param {Array<{service:string,label:string,summary:object,parity:object}>} input.services
 * @param {string} input.generatedAt
 * @param {number} [input.targetMs]
 * @returns {Readonly<object>}
 */
export function buildFrictionReport({
  zip,
  services,
  generatedAt,
  targetMs = FRICTION_TARGET_MS
} = {}) {
  if (!zip?.baseline?.counts) {
    refuse('missing_baseline', 'A friction report needs the measured ZIP baseline');
  }
  if (!Array.isArray(services) || services.length === 0) {
    refuse('missing_services', 'A friction report needs at least one measured service');
  }
  for (const entry of services) {
    const blocked = entry?.blocked;
    if (blocked) {
      if (typeof blocked.code !== 'string' || !blocked.code) {
        refuse('invalid_service_report',
          'A blocked service needs a stable code', { service: entry?.service });
      }
      continue;
    }
    if (!entry?.service || !entry?.parity || !VERDICTS.includes(entry.parity.verdict)) {
      refuse('invalid_service_report',
        'Each service needs a measured summary and a parity verdict', { service: entry?.service });
    }
  }
  isoOrRefuse(generatedAt, 'generatedAt');

  const measured = zip.measurement ?? null;
  const measuredServices = services.filter(entry => !entry.blocked);
  const verdicts = {
    pass: measuredServices.filter(entry => entry.parity.verdict === 'pass').length,
    pending: measuredServices.filter(entry => entry.parity.verdict === 'pending_measurement').length,
    fail: measuredServices.filter(entry => entry.parity.verdict === 'fail').length,
    blocked: services.filter(entry => entry.blocked).length
  };
  const overall = verdicts.fail ? 'fail'
    : (verdicts.blocked ? 'blocked'
      : (verdicts.pending ? 'pending_measurement' : 'pass'));

  const report = {
    v: FRICTION_REPORT_VERSION,
    kind: FRICTION_REPORT_KIND,
    methodVersion: FRICTION_METHOD_VERSION,
    generatedAt,
    target: {
      ms: targetMs,
      label: 'Under five minutes for supported uncomplicated activation',
      rule: 'measured from an owner trace, never promised from a rehearsal',
      status: overall === 'fail' ? 'fail' : (overall === 'pass' ? 'measured' : 'pending_measurement')
    },
    method: METHOD,
    baseline: {
      service: zip.baseline.service,
      label: zip.baseline.label,
      source: zip.baseline.source,
      journey: zip.baseline.journey,
      counts: zip.baseline.counts,
      providerSteps: zip.baseline.providerSteps,
      measured: measured
        ? {
            counts: measured.counts,
            platformMs: measured.platformMs,
            provenance: measured.provenance ?? null,
            background: measured.background ?? null,
            providerCalls: measured.providerCalls ?? null
          }
        : null
    },
    services: services.map(entry => {
      if (entry.blocked) {
        return {
          service: entry.service,
          label: entry.label,
          source: 'blocked',
          blocked: {
            code: entry.blocked.code,
            reference: entry.blocked.reference ?? null,
            message: entry.blocked.message,
            stage: entry.blocked.stage ?? null
          },
          counts: null,
          manual: null,
          provider: null,
          timing: null,
          screenAudit: null,
          parity: null
        };
      }
      return {
        service: entry.service,
        label: entry.label,
        source: entry.summary.source,
        counts: entry.summary.counts,
        manual: entry.summary.manual,
        provider: {
          approvals: entry.summary.provider.approvals,
          steps: entry.summary.provider.steps,
          all: entry.summary.provider.all,
          avoidable: entry.summary.provider.avoidable,
          byProvider: entry.summary.provider.byProvider,
          expected: entry.summary.provider.expected,
          completeness: entry.summary.provider.completeness
        },
        timing: entry.summary.timing,
        screenAudit: entry.summary.screenAudit,
        parity: entry.parity
      };
    }),
    criteria: CRITERIA,
    verdicts: Object.freeze({ ...verdicts, overall }),
    disclosures: DISCLOSURES
  };

  assertRedacted(report);
  return deepFreeze(report);
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const nested of Object.values(value)) deepFreeze(nested);
  return Object.freeze(value);
}

const STATUS_MARK = Object.freeze({
  pass: 'PASS',
  pending: 'NOT MEASURED',
  fail: 'FAIL'
});

const TARGET_LABEL = Object.freeze({
  measured_pass: 'measured pass',
  measured_fail: 'measured fail',
  not_measured: 'not measured'
});

function cell(value) {
  return String(value).replace(/\|/g, '\\|');
}

/**
 * Render the report as Markdown. Counts and labels only; no secret material.
 */
export function formatFrictionReport(report) {
  if (!report || report.kind !== FRICTION_REPORT_KIND) {
    refuse('invalid_report', 'formatFrictionReport needs buildFrictionReport() output');
  }
  const lines = [];
  const baseline = report.baseline;
  lines.push('# WS13 friction parity report');
  lines.push('');
  lines.push('Generated ' + report.generatedAt + ' · method v' + report.methodVersion +
    ' · target ' + report.target.ms + ' ms (' + report.target.rule + ')');
  lines.push('');
  lines.push('## Baseline — existing ZIP launch (re-measured)');
  lines.push('');
  lines.push('| Measure | ZIP launch |');
  lines.push('| --- | ---: |');
  lines.push('| Required clicks | ' + baseline.counts.requiredClicks + ' |');
  lines.push('| Provider approvals | ' + baseline.counts.providerApprovals + ' |');
  lines.push('| Manual inputs | ' + baseline.counts.manualInputs + ' |');
  lines.push('| Owner effort | ' + baseline.counts.effort + ' |');
  if (baseline.measured) {
    lines.push('| Re-measured clicks | ' + baseline.measured.counts.requiredClicks + ' |');
    lines.push('| Re-measured provider approvals | ' + baseline.measured.counts.providerApprovals + ' |');
    lines.push('| Re-measured manual inputs | ' + baseline.measured.counts.manualInputs + ' |');
    lines.push('| Re-measured platform time | ' + baseline.measured.platformMs + ' ms |');
  }
  lines.push('| Source | `' + baseline.source + '` |');
  lines.push('');
  if (baseline.providerSteps.length) {
    lines.push('Unavoidable provider steps in the ZIP baseline: ' + baseline.providerSteps
      .map(step => step.provider + ' ' + step.category + ' (' + step.id + ')').join(', ') + '.');
    lines.push('');
  }
  lines.push('The ZIP baseline is the recorded WS1 first-time owner journey. A returning owner ' +
    'with existing provider grants can only be lower, so the service journeys below are ' +
    'compared against the stricter baseline.');
  lines.push('');

  lines.push('## Service activation versus ZIP launch');
  lines.push('');
  lines.push('| Service | Clicks | Provider approvals | Manual inputs | Unjustified | Secrets | IDs | ' +
    'Duplicate entry | Effort | Provider steps | Measured time | Five-minute target | Verdict |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |');
  for (const entry of report.services) {
    if (entry.blocked) {
      lines.push('| ' + cell(entry.label) + ' | — | — | — | — | — | — | — | — | — | — | ' +
        'not measurable | blocked |');
      continue;
    }
    lines.push('| ' + cell(entry.label) + ' | ' + entry.counts.requiredClicks + ' | ' +
      entry.counts.providerApprovals + ' | ' + entry.counts.manualInputs + ' | ' +
      entry.manual.unjustified + ' | ' + entry.manual.secrets + ' | ' +
      entry.manual.identifiers + ' | ' + entry.manual.duplicateEntries + ' | ' +
      entry.counts.effort + ' | ' + entry.provider.all.length + ' | ' +
      (entry.timing.measured
        ? entry.timing.ownerActiveMs + ' ms owner'
        : entry.timing.platformMs + ' ms platform') + ' | ' +
      (TARGET_LABEL[entry.timing.targetStatus] ?? entry.timing.targetStatus) + ' | ' +
      entry.parity.verdict + ' |');
  }
  lines.push('');
  lines.push('Rehearsal rows show measured platform time for the non-provider work; owner-trace rows ' +
    'show owner-active time with provider page time excluded. Neither is a promise.');
  lines.push('');

  const blocked = report.services.filter(entry => entry.blocked);
  if (blocked.length) {
    lines.push('## Blocked services');
    lines.push('');
    lines.push('These services could not complete activation, so no friction parity is claimed for them.');
    lines.push('');
    lines.push('| Service | Stage | Reference | What the owner sees |');
    lines.push('| --- | --- | --- | --- |');
    for (const entry of blocked) {
      lines.push('| ' + cell(entry.label) + ' | ' + cell(entry.blocked.stage ?? '—') + ' | ' +
        cell(entry.blocked.reference ?? '—') + ' | ' + cell(entry.blocked.message) + ' |');
    }
    lines.push('');
  }

  lines.push('## Criterion detail');
  lines.push('');
  for (const entry of report.services) {
    if (entry.blocked) continue;
    lines.push('### ' + entry.label + ' (`' + entry.service + '`)');
    lines.push('');
    for (const check of entry.parity.checks) {
      lines.push('- **' + check.label + ' — ' + (STATUS_MARK[check.status] ?? check.status) + '** — ' +
        check.detail);
    }
    lines.push('');
    if (entry.provider.all.length) {
      lines.push('Unavoidable provider steps recorded separately:');
      lines.push('');
      lines.push('| Step | Provider | Category | Owner performs | Why it stays with the owner |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const step of entry.provider.all) {
        lines.push('| ' + cell(step.label) + ' | ' + cell(step.provider) + ' | ' +
          cell(step.category) + ' | ' + (step.ownerPerforms ? 'yes' : 'no') + ' | ' +
          cell(step.reason) + ' |');
      }
      lines.push('');
    }
  }

  lines.push('## What this report does and does not prove');
  lines.push('');
  for (const line of report.disclosures) lines.push('- ' + line);
  lines.push('');
  lines.push('Overall verdict: **' + report.verdicts.overall + '** (' +
    report.verdicts.pass + ' pass, ' + report.verdicts.pending + ' pending measurement, ' +
    report.verdicts.fail + ' fail, ' + report.verdicts.blocked + ' blocked).');
  lines.push('');
  return lines.join('\n');
}

export function reportToJson(report) {
  if (!report || report.kind !== FRICTION_REPORT_KIND) {
    refuse('invalid_report', 'reportToJson needs buildFrictionReport() output');
  }
  return JSON.stringify(report, null, 2);
}

export function assertReportRedacted(report) {
  if (!report || typeof report !== 'object') {
    refuse('invalid_report', 'assertReportRedacted needs a report object');
  }
  assertRedacted(report);
  return true;
}
