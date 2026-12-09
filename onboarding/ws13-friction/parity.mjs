// WS13 — parity against the measured ZIP launch baseline.
//
// The baseline is read from the WS1 inventory, not re-declared. The ZIP trace
// re-measurement is checked against those recorded counts, so a silent drift
// in either the baseline or the trace fails loudly instead of quietly moving
// the target.

import {
  ZIP_LAUNCH,
  deriveJourneyCounts,
  primaryJourney
} from '../../src/ws1-baseline/inventory.mjs';
import { FRICTION_TARGET_MS } from './method.mjs';
import { refuse } from './recorder.mjs';

const PROVIDER_DASHBOARDS = new Set(['github', 'cloudflare']);

function providerStepsFor(steps) {
  const approvals = steps
    .filter(step => step.kind === 'provider-approval' && step.required === true)
    .map(step => Object.freeze({
      id: step.id,
      label: step.label,
      provider: step.provider ?? 'provider',
      category: 'consent'
    }));
  const dashboards = steps
    .filter(step => step.kind === 'manual-input' && step.required === true &&
      PROVIDER_DASHBOARDS.has(step.dashboard))
    .map(step => Object.freeze({
      id: step.id,
      label: step.label,
      provider: step.dashboard,
      category: 'dashboard'
    }));
  return Object.freeze([...approvals, ...dashboards]);
}

/**
 * The measured ZIP launch baseline. Counts come from the WS1 inventory's own
 * primary journey so this module cannot fork a second baseline.
 *
 * @param {object} [options]
 * @param {object} [options.zip] the WS1 ZIP_LAUNCH record
 * @returns {object}
 */
export function zipBaseline({ zip = ZIP_LAUNCH } = {}) {
  const primary = primaryJourney(zip);
  const steps = primary.entry.steps;
  const counts = deriveJourneyCounts(primary.entry);
  return Object.freeze({
    service: zip.id,
    label: zip.label,
    source: 'src/ws1-baseline/inventory.mjs',
    journey: primary.key,
    counts: Object.freeze({
      requiredClicks: counts.requiredClicks,
      optionalClicks: counts.optionalClicks,
      conditionalClicks: counts.conditionalClicks,
      providerApprovals: counts.providerApprovals,
      manualInputs: counts.manualInputs,
      effort: counts.effort,
      dashboards: counts.dashboards
    }),
    providerSteps: providerStepsFor(steps)
  });
}

function check(id, label, status, detail, evidence) {
  return Object.freeze({
    id,
    label,
    status,
    detail,
    evidence: Object.freeze({ ...evidence })
  });
}

/**
 * Compare one measured service journey against the ZIP launch baseline.
 *
 * @param {object} input
 * @param {object} input.baseline `zipBaseline()`
 * @param {object} input.candidate `summarizeFriction()` output
 * @param {number} [input.targetMs]
 * @returns {object}
 */
export function compareParity({ baseline, candidate, targetMs = FRICTION_TARGET_MS } = {}) {
  if (!baseline?.counts || !candidate?.counts) {
    refuse('missing_parity_input', 'Parity needs a baseline and a measured candidate journey');
  }
  const b = baseline.counts;
  const c = candidate.counts;
  const manual = candidate.manual;
  const timing = candidate.timing;
  const checks = [];

  const manualOk = manual.unjustified === 0 && c.manualInputs <= b.manualInputs;
  checks.push(check(
    'manual_actions_justified',
    'No extra non-provider manual actions',
    manualOk ? 'pass' : 'fail',
    manual.unjustified + ' unjustified manual action(s); ' + c.manualInputs +
      ' manual input(s) against the ZIP baseline of ' + b.manualInputs,
    {
      unjustified: manual.unjustified,
      manualInputs: c.manualInputs,
      baselineManualInputs: b.manualInputs,
      byClass: manual.byClass
    }
  ));

  const secretsOk = manual.secrets === 0 && manual.identifiers === 0;
  const screensOk = !candidate.screenAudit?.checked ||
    candidate.screenAudit.violations.length === 0;
  checks.push(check(
    'no_manual_secrets_or_ids',
    'Zero shell commands, manual secrets or copied IDs',
    secretsOk && screensOk ? 'pass' : 'fail',
    manual.secrets + ' secret input(s), ' + manual.identifiers + ' copied identifier(s), ' +
      (candidate.screenAudit?.checked
        ? candidate.screenAudit.violations.length + ' screen violation(s)'
        : 'screen audit not supplied'),
    {
      secrets: manual.secrets,
      identifiers: manual.identifiers,
      screensChecked: Boolean(candidate.screenAudit?.checked),
      screenViolations: candidate.screenAudit?.violations ?? []
    }
  ));

  const duplicateOk = manual.duplicateEntries === 0;
  checks.push(check(
    'no_duplicate_data_entry',
    'No duplicate data entry',
    duplicateOk ? 'pass' : 'fail',
    manual.repeatedFacts.length + ' fact(s) entered twice; ' +
      manual.knownFactEntries.length + ' known fact(s) asked again',
    {
      repeatedFacts: manual.repeatedFacts,
      knownFactEntries: manual.knownFactEntries
    }
  ));

  const effortOk = c.effort <= b.effort &&
    c.requiredClicks <= b.requiredClicks &&
    c.providerApprovals <= b.providerApprovals;
  checks.push(check(
    'effort_within_zip_baseline',
    'Owner effort within the existing ZIP launch',
    effortOk ? 'pass' : 'fail',
    'effort ' + c.effort + ' vs ' + b.effort + '; clicks ' + c.requiredClicks + ' vs ' +
      b.requiredClicks + '; provider approvals ' + c.providerApprovals + ' vs ' +
      b.providerApprovals,
    {
      effort: c.effort,
      baselineEffort: b.effort,
      requiredClicks: c.requiredClicks,
      baselineRequiredClicks: b.requiredClicks,
      providerApprovals: c.providerApprovals,
      baselineProviderApprovals: b.providerApprovals
    }
  ));

  const completeness = candidate.provider.completeness;
  const providerOk = candidate.provider.avoidable.length === 0 &&
    (!completeness.checked ||
      (completeness.missingSteps.length === 0 && completeness.missingApprovals.length === 0));
  const providerStatus = providerOk
    ? (completeness.checked ? 'pass' : 'pending')
    : 'fail';
  checks.push(check(
    'provider_steps_recorded',
    'Unavoidable provider steps recorded separately',
    providerStatus,
    candidate.provider.all.length + ' provider step(s) recorded, ' +
      candidate.provider.avoidable.length + ' marked avoidable; ' +
      (completeness.checked
        ? completeness.missingSteps.length + ' expected step(s) and ' +
          completeness.missingApprovals.length + ' expected consent(s) missing'
        : 'expected provider steps were not declared'),
    {
      recorded: candidate.provider.all.map(step => ({
        id: step.id, provider: step.provider, category: step.category
      })),
      avoidable: candidate.provider.avoidable.map(step => step.id),
      expected: candidate.provider.expected,
      missingSteps: completeness.missingSteps,
      missingApprovals: completeness.missingApprovals
    }
  ));

  const targetOk = timing.targetStatus === 'measured_pass';
  checks.push(check(
    'five_minute_target',
    'Under five minutes for supported uncomplicated activation',
    timing.targetStatus === 'measured_fail' ? 'fail' : (targetOk ? 'pass' : 'pending'),
    timing.targetStatus === 'not_measured'
      ? 'not measured from an owner trace; rehearsal measured ' + timing.platformMs +
        ' ms of platform time (' + (timing.platformWithinTarget ? 'within' : 'over') +
        ' the ' + targetMs + ' ms target for the platform portion), which cannot stand in ' +
        'for owner time'
      : 'owner-active ' + timing.ownerActiveMs + ' ms (' + timing.providerWaitMs +
        ' ms provider time excluded) against ' + targetMs + ' ms',
    {
      status: timing.targetStatus,
      source: timing.source,
      ownerActiveMs: timing.ownerActiveMs,
      providerWaitMs: timing.providerWaitMs,
      platformMs: timing.platformMs,
      targetMs
    }
  ));

  const failed = checks.filter(entry => entry.status === 'fail');
  const pending = checks.filter(entry => entry.status === 'pending');
  const verdict = failed.length ? 'fail' : (pending.length ? 'pending_measurement' : 'pass');

  return Object.freeze({
    service: candidate.service,
    label: candidate.label,
    baseline: Object.freeze({
      service: baseline.service,
      label: baseline.label,
      counts: baseline.counts,
      source: baseline.source
    }),
    source: candidate.source,
    checks: Object.freeze(checks),
    verdict,
    failed: Object.freeze(failed.map(entry => entry.id)),
    pending: Object.freeze(pending.map(entry => entry.id)),
    summary: Object.freeze({
      requiredClicks: c.requiredClicks,
      providerApprovals: c.providerApprovals,
      manualInputs: c.manualInputs,
      effort: c.effort,
      unjustified: manual.unjustified,
      secrets: manual.secrets,
      identifiers: manual.identifiers,
      duplicateEntries: manual.duplicateEntries,
      providerSteps: candidate.provider.all.length,
      platformMs: timing.platformMs,
      targetStatus: timing.targetStatus
    })
  });
}

/**
 * Refuse a parity result that failed. Pending measurements are allowed by
 * default because "measure, do not promise" must not turn an unmeasured
 * rehearsal into a failure of the supported journey.
 */
export function assertParity(parity, { allowPending = true } = {}) {
  if (!parity || !Array.isArray(parity.checks)) {
    refuse('missing_parity_result', 'assertParity needs a compareParity() result');
  }
  if (parity.verdict === 'fail') {
    const failed = parity.checks.filter(entry => entry.status === 'fail');
    refuse('friction_parity_failed',
      'Friction parity failed: ' + failed.map(entry => entry.id).join(', '),
      { failed: failed.map(entry => ({ id: entry.id, detail: entry.detail })) });
  }
  if (!allowPending && parity.verdict === 'pending_measurement') {
    refuse('friction_parity_pending',
      'Friction parity is pending: ' + parity.pending.join(', '),
      { pending: parity.pending });
  }
  return parity;
}

/**
 * The ZIP trace is the WS13 re-measurement of the existing launch. It must
 * still agree with the WS1 inventory's recorded counts.
 */
export function assertBaselineConsistency({ recorded, measured } = {}) {
  if (!recorded || !measured) {
    refuse('missing_baseline_counts', 'Baseline consistency needs recorded and measured counts');
  }
  const drift = ['requiredClicks', 'providerApprovals', 'manualInputs', 'effort']
    .filter(key => recorded[key] !== measured[key])
    .map(key => ({ key, recorded: recorded[key], measured: measured[key] }));
  if (drift.length) {
    refuse('baseline_count_drift',
      'The ZIP trace no longer matches the WS1 baseline counts', { drift });
  }
  return true;
}
