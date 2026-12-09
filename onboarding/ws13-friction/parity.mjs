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

// The WS1 first-time journey starts before GitHub and Cloudflare are connected.
// A service activation starts after the ordinary sign-in grant, so the fair
// comparison removes the steps that only establish that connection. These are
// classifications of the same WS1 steps, not a second baseline: the remaining
// steps and their counts are still derived from `inventory.mjs`.
const CONNECTION_STEP_IDS = new Set([
  'zip.connect-github',
  'zip.install-github-app',
  'zip.refresh-after-install',
  'zip.select-repositories',
  'zip.connect-cloudflare',
  'zip.select-account',
  'zip.use-account'
]);

/**
 * True when a WS1 step only exists because the owner is connecting a provider
 * account for the first time: the OAuth/installation consents, the two
 * connection clicks, the post-install reload, and repository/account selection.
 *
 * @param {object} step a WS1 or ZIP-trace step
 * @returns {boolean}
 */
export function isAlreadyConnectedStep(step) {
  if (!step || typeof step !== 'object') return false;
  if (step.kind === 'provider-approval') return true;
  return CONNECTION_STEP_IDS.has(step.id);
}

/**
 * Remove the first-time connection steps from a WS1 or ZIP-trace journey. The
 * remaining steps are the actions an already-connected owner still performs.
 *
 * @param {ReadonlyArray<object>} steps
 * @returns {ReadonlyArray<object>}
 */
export function alreadyConnectedSteps(steps) {
  if (!Array.isArray(steps)) refuse('invalid_baseline_steps', 'Journey steps must be an array');
  return Object.freeze(steps.filter(step => !isAlreadyConnectedStep(step)));
}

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

function pickCounts(counts) {
  return Object.freeze({
    requiredClicks: counts.requiredClicks,
    optionalClicks: counts.optionalClicks,
    conditionalClicks: counts.conditionalClicks,
    providerApprovals: counts.providerApprovals,
    manualInputs: counts.manualInputs,
    effort: counts.effort,
    dashboards: counts.dashboards
  });
}

/**
 * The measured ZIP launch baseline. Counts come from the WS1 inventory's own
 * primary journey so this module cannot fork a second baseline.
 *
 * `counts` is the comparison ceiling an already-connected owner faces: the same
 * WS1 primary journey with the connect, consent, install and account-selection
 * steps removed. `firstTime.counts` keeps the recorded first-time journey as
 * context only; it is a looser ceiling, not a stricter one.
 *
 * @param {object} [options]
 * @param {object} [options.zip] the WS1 ZIP_LAUNCH record
 * @returns {object}
 */
export function zipBaseline({ zip = ZIP_LAUNCH } = {}) {
  const primary = primaryJourney(zip);
  const steps = primary.entry.steps;
  const firstTimeCounts = deriveJourneyCounts(primary.entry);
  const connected = alreadyConnectedSteps(steps);
  const connectedCounts = deriveJourneyCounts({ steps: connected });
  const excluded = steps.filter(step => isAlreadyConnectedStep(step));
  return Object.freeze({
    service: zip.id,
    label: zip.label,
    source: 'src/ws1-baseline/inventory.mjs',
    journey: 'already_connected',
    derivedFrom: primary.key,
    accountState: 'already_connected',
    basis:
      'The WS1 first-time journey with connect, consent, install and account-selection steps ' +
      'removed, because a service activation starts after the ordinary sign-in grant.',
    counts: pickCounts(connectedCounts),
    firstTime: Object.freeze({
      journey: primary.key,
      label: primary.entry.label,
      counts: pickCounts(firstTimeCounts),
      providerSteps: providerStepsFor(steps)
    }),
    excludedSteps: Object.freeze(excluded.map(step => Object.freeze({
      id: step.id,
      kind: step.kind,
      label: step.label,
      reason: step.kind === 'provider-approval'
        ? 'Provider consent is already granted before service activation.'
        : 'The provider account is already connected and selected before service activation.'
    }))),
    providerSteps: providerStepsFor(connected)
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
  const firstTime = baseline.firstTime?.counts ?? baseline.counts;
  const c = candidate.counts;
  const manual = candidate.manual;
  const timing = candidate.timing;
  const checks = [];

  const extraEffort = c.effort - b.effort;
  const extraClicks = Math.max(0, c.requiredClicks - b.requiredClicks);
  const extraManualInputs = Math.max(0, c.manualInputs - b.manualInputs);
  const extraProviderApprovals = Math.max(0, c.providerApprovals - b.providerApprovals);
  const extraActions = extraEffort > 0
    ? [
        Object.freeze({
          kind: 'click',
          count: extraClicks,
          justified: extraClicks === 0,
          justification: extraClicks === 0
            ? 'No extra click.'
            : 'A click has no consent or configuration basis unless the journey declares one.'
        }),
        Object.freeze({
          kind: 'manual_input',
          count: extraManualInputs,
          justified: extraManualInputs === 0 || manual.unjustified === 0,
          justification: extraManualInputs === 0
            ? 'No extra manual input.'
            : (manual.unjustified === 0
                ? 'Consent or configuration the owner must decide.'
                : 'A manual input is a secret, identifier or known fact.')
        }),
        Object.freeze({
          kind: 'provider_approval',
          count: extraProviderApprovals,
          justified: extraProviderApprovals === 0 ||
            candidate.provider.avoidable.length === 0,
          justification: extraProviderApprovals === 0
            ? 'No extra provider approval.'
            : (candidate.provider.avoidable.length === 0
                ? 'Incremental provider consent, recorded separately as a provider step.'
                : 'A provider step is marked avoidable.')
        })
      ]
    : [];

  const manualOk = manual.unjustified === 0 && c.manualInputs <= b.manualInputs;
  checks.push(check(
    'manual_actions_justified',
    'No extra non-provider manual actions',
    manualOk ? 'pass' : 'fail',
    manual.unjustified + ' unjustified manual action(s); ' + c.manualInputs +
      ' manual input(s) against the already-connected ZIP baseline of ' + b.manualInputs +
      ' (first-time context: ' + firstTime.manualInputs + ')',
    {
      unjustified: manual.unjustified,
      manualInputs: c.manualInputs,
      baselineManualInputs: b.manualInputs,
      firstTimeManualInputs: firstTime.manualInputs,
      extraManualInputs,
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

  // Extra effort is allowed only when it is justified consent/configuration
  // (an extra manual input or an incremental provider approval). An extra
  // platform click has no such basis, so exceeding the connected baseline with
  // extra clicks is a failure rather than a silent pass.
  const unjustifiedExtra = extraEffort > 0 &&
    (extraClicks > 0 || manual.unjustified > 0 ||
      candidate.provider.avoidable.length > 0);
  const effortOk = extraEffort <= 0 || !unjustifiedExtra;
  checks.push(check(
    'effort_within_zip_baseline',
    'Owner effort within the already-connected ZIP launch',
    effortOk ? 'pass' : 'fail',
    effortOk
      ? (extraEffort <= 0
          ? 'effort ' + c.effort + ' vs ' + b.effort + '; no extra owner effort'
          : 'effort ' + c.effort + ' vs ' + b.effort + '; +' + extraEffort +
            ' is justified consent/configuration with no extra click')
      : 'effort ' + c.effort + ' vs ' + b.effort + '; +' + extraEffort +
        ' with ' + extraClicks + ' extra click(s) that have no consent or configuration basis',
    {
      effort: c.effort,
      baselineEffort: b.effort,
      firstTimeEffort: firstTime.effort,
      requiredClicks: c.requiredClicks,
      baselineRequiredClicks: b.requiredClicks,
      providerApprovals: c.providerApprovals,
      baselineProviderApprovals: b.providerApprovals,
      extraEffort,
      extraClicks,
      extraManualInputs,
      extraProviderApprovals,
      extraActions: Object.freeze(extraActions)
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
      accountState: baseline.accountState,
      basis: baseline.basis,
      counts: baseline.counts,
      firstTime: baseline.firstTime,
      excludedSteps: baseline.excludedSteps,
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
      extraEffort,
      extraClicks,
      extraManualInputs,
      extraProviderApprovals,
      extraActions: Object.freeze(extraActions),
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
 * still agree with the WS1 inventory's recorded counts, for both the full
 * first-time journey and the already-connected journey derived from it.
 *
 * @param {object} input
 * @param {{connected:object, firstTime:object}} input.recorded
 * @param {{connected:object, firstTime:object}} input.measured
 */
export function assertBaselineConsistency({ recorded, measured } = {}) {
  if (!recorded || !measured) {
    refuse('missing_baseline_counts', 'Baseline consistency needs recorded and measured counts');
  }
  const keys = ['requiredClicks', 'providerApprovals', 'manualInputs', 'effort'];
  const drift = [];
  for (const [state, recordedCounts, measuredCounts] of [
    ['already_connected', recorded.connected, measured.connected],
    ['first_time', recorded.firstTime, measured.firstTime]
  ]) {
    if (!recordedCounts || !measuredCounts) {
      refuse('missing_baseline_counts',
        'Baseline consistency needs ' + state + ' recorded and measured counts');
    }
    for (const key of keys) {
      if (recordedCounts[key] !== measuredCounts[key]) {
        drift.push({
          state,
          key,
          recorded: recordedCounts[key],
          measured: measuredCounts[key]
        });
      }
    }
  }
  if (drift.length) {
    refuse('baseline_count_drift',
      'The ZIP trace no longer matches the WS1 baseline counts', { drift });
  }
  return true;
}
