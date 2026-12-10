// WS13 journey tests.
//
// These drive the real ZIP trace and the real activation shell, then assert the
// measured numbers: no unjustified manual action, no secret or copied id, no
// duplicate data entry, provider steps recorded separately, and the report
// honest about what a rehearsal can and cannot measure.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CRITERIA,
  FRICTION_TARGET_MS,
  assertReportRedacted,
  buildFrictionReport,
  compareParity,
  formatFrictionReport,
  reportToJson,
  zipBaseline
} from '../../onboarding/ws13-friction/index.mjs';
import {
  SUPPORTED_SERVICES,
  measureServiceActivation,
  measureSupportedServices,
  measureZipLaunchBaseline,
  postLaunchProviderSession
} from './support.mjs';
import { SCOPE_BASELINE } from '../../src/ws1-baseline/inventory.mjs';

let servicesPromise = null;
function measuredServices() {
  servicesPromise ??= measureSupportedServices();
  return servicesPromise;
}

test('the measured account is the WS1 post-launch grant, not a widened one', () => {
  const session = postLaunchProviderSession();
  assert.deepEqual([...session.scopes.cloudflare].sort(),
    [...SCOPE_BASELINE.cloudflare.base].sort());
  assert.equal(session.scopes.cloudflare.includes('d1.write'), false);
  assert.equal(session.scopes.cloudflare.includes('workers-scripts.admin'), false);
  assert.equal(session.connected.github, true);
  assert.equal(session.connected.cloudflare, true);
});

test('the existing ZIP launch re-measures to both WS1 baseline counts', async () => {
  const zip = await measureZipLaunchBaseline();
  assert.equal(zip.measurement.counts.requiredClicks, 6);
  assert.equal(zip.measurement.counts.providerApprovals, 3);
  assert.equal(zip.measurement.counts.manualInputs, 5);
  assert.equal(zip.measurement.counts.effort, 14);
  assert.equal(zip.measurement.connectedCounts.requiredClicks, 2);
  assert.equal(zip.measurement.connectedCounts.providerApprovals, 0);
  assert.equal(zip.measurement.connectedCounts.manualInputs, 2);
  assert.equal(zip.measurement.connectedCounts.effort, 4);
  assert.equal(zip.measurement.background.pendingWithoutProgression, true);
  assert.equal(zip.measurement.background.liveWithoutProgression, true);
  assert.equal(zip.measurement.providerCalls.fileCommitMutations, 1);
  assert.ok(zip.measurement.platformMs > 0);
  assert.equal(zip.baseline.counts.effort, zipBaseline().counts.effort);
  assert.equal(zip.baseline.firstTime.counts.effort, 14);
});

test('every measured service is judged against the already-connected baseline', async () => {
  const services = await measuredServices();
  const measured = services.filter(entry => !entry.blocked);
  assert.ok(measured.length >= 5, 'at least five services measured');
  for (const entry of measured) {
    // These criteria pass for every supported service.
    assert.equal(entry.summary.manual.unjustified, 0, entry.service + ' unjustified');
    assert.equal(entry.summary.manual.secrets, 0, entry.service + ' secrets');
    assert.equal(entry.summary.manual.identifiers, 0, entry.service + ' identifiers');
    assert.equal(entry.summary.manual.duplicateEntries, 0, entry.service + ' duplicates');
    assert.equal(entry.summary.screenAudit.violations.length, 0, entry.service + ' screen audit');
    assert.ok(entry.summary.screenAudit.screens > 0);
    assert.equal(entry.summary.provider.completeness.missingSteps.length, 0, entry.service);
    assert.equal(entry.summary.provider.completeness.missingApprovals.length, 0, entry.service);
    // The report may honestly fail the effort criterion, but it must say why.
    if (entry.parity.verdict === 'fail') {
      assert.ok(entry.parity.failed.includes('effort_within_zip_baseline'), entry.service);
      assert.ok(entry.parity.summary.extraClicks > 0, entry.service + ' extra clicks');
      assert.ok(entry.parity.summary.extraActions.some(action => action.kind === 'click' &&
        !action.justified), entry.service + ' unjustified click disclosed');
    }
  }
});

test('every extra run click fails even when fewer inputs offset it in total effort', async () => {
  const services = await measuredServices();
  const byId = new Map(services.map(entry => [entry.service, entry]));
  for (const serviceId of ['forms', 'domain', 'email_routing', 'analytics', 'redirects']) {
    const entry = byId.get(serviceId);
    assert.ok(entry && !entry.blocked, serviceId + ' measured');
    assert.equal(entry.parity.verdict, 'fail', serviceId);
    assert.ok(entry.parity.failed.includes('effort_within_zip_baseline'), serviceId);
    assert.ok(entry.parity.summary.extraClicks > 0, serviceId);
    assert.match(entry.parity.checks.find(check => check.id === 'effort_within_zip_baseline').detail,
      /extra click/);
  }
  for (const serviceId of ['analytics', 'redirects']) {
    const entry = byId.get(serviceId);
    assert.ok(entry && !entry.blocked, serviceId + ' measured');
    assert.equal(entry.parity.summary.extraClicks, 1, serviceId);
    assert.ok(entry.parity.summary.extraEffort <= 0, serviceId);
  }
});

test('an already-connected account needs no provider consent for analytics', async () => {
  const measured = await measureServiceActivation({ serviceId: 'analytics' });
  assert.equal(measured.summary.counts.providerApprovals, 0);
  assert.equal(measured.summary.counts.requiredClicks, 3);
  assert.equal(measured.summary.counts.manualInputs, 1);
  assert.equal(measured.summary.manual.byClass.consent, 1);
  assert.equal(measured.summary.manual.byClass.configuration, 0);
  assert.deepEqual(measured.events.map(event => event.id), [
    'analytics.ack.analytics-privacy-acknowledgement',
    'analytics.add',
    'analytics.approve',
    'analytics.apply',
    'analytics.verified'
  ]);
});

test('forms asks for the one missing permission and records it as a provider step', async () => {
  const measured = await measureServiceActivation({ serviceId: 'forms' });
  assert.equal(measured.summary.counts.providerApprovals, 1);
  assert.equal(measured.summary.provider.all.length, 1);
  assert.equal(measured.summary.provider.all[0].provider, 'cloudflare');
  assert.equal(measured.summary.provider.all[0].category, 'consent');
  assert.ok(measured.events.some(event => event.id === 'forms.recheck'));
  assert.equal(measured.summary.counts.requiredClicks, 4);
  assert.equal(measured.summary.manual.byClass.consent, 1);
  assert.equal(measured.summary.manual.byClass.configuration, 0);
});

test('email forwarding asks only for the inbox, never the verified hostname', async () => {
  const measured = await measureServiceActivation({ serviceId: 'email_routing' });
  const configuration = measured.summary.actions.filter(event =>
    event.kind === 'manual_input' && event.inputClass === 'configuration');
  assert.equal(configuration.length, 1);
  assert.equal(configuration[0].fact, 'email_rule.destination');
  assert.equal(measured.summary.manual.duplicateEntries, 0);
  assert.equal(measured.summary.manual.knownFactEntries.length, 0);
  assert.ok(measured.summary.provider.all.some(step =>
    step.id === 'cloudflare-email-routing-enablement'));
});

test('a custom domain asks once for the hostname and records DNS/TLS separately', async () => {
  const measured = await measureServiceActivation({ serviceId: 'domain' });
  const configuration = measured.summary.actions.filter(event =>
    event.kind === 'manual_input' && event.inputClass === 'configuration');
  assert.equal(configuration.length, 1);
  assert.equal(configuration[0].fact, 'pages_domain.hostname');
  assert.ok(measured.summary.provider.all.some(step =>
    step.provider === 'cloudflare' && step.category === 'dashboard'));
  assert.equal(measured.summary.counts.providerApprovals, 0);
});

test('a service that cannot complete is reported as blocked, not silently dropped', async () => {
  const services = await measuredServices();
  assert.equal(services.length, SUPPORTED_SERVICES.length);
  for (const entry of services) {
    if (entry.blocked) {
      assert.equal(entry.blocked.code, 'activation_blocked');
      assert.ok(entry.blocked.message.length > 0);
      assert.equal(entry.parity, undefined);
    } else {
      // A measured failure is allowed, but it must carry its checks.
      assert.ok(Array.isArray(entry.parity.checks));
      assert.ok(['pass', 'pending_measurement', 'fail'].includes(entry.parity.verdict));
    }
  }
});

test('the report keeps the five-minute target unmeasured until an owner trace exists', async () => {
  const zip = await measureZipLaunchBaseline();
  const services = await measuredServices();
  const report = buildFrictionReport({
    zip,
    services,
    generatedAt: '2026-12-09T12:00:00.000Z'
  });
  const measured = report.services.filter(entry => !entry.blocked);
  assert.ok(measured.length >= 5);
  for (const entry of measured) {
    assert.equal(entry.timing.targetStatus, 'not_measured');
    assert.equal(entry.timing.targetMs, FRICTION_TARGET_MS);
    assert.equal(entry.timing.platformWithinTarget, true);
  }
  const expectedTarget = report.verdicts.fail
    ? 'fail'
    : ((report.verdicts.blocked || report.verdicts.pending) ? 'pending_measurement' : 'measured');
  assert.equal(report.target.status, expectedTarget);
  assert.equal(report.criteria.length, CRITERIA.length);

  const markdown = formatFrictionReport(report);
  assert.match(markdown, /# WS13 friction parity report/);
  assert.match(markdown, /Already connected \(comparison\)/);
  assert.match(markdown, /First-time \(context\)/);
  assert.match(markdown, /Extra owner effort versus the already-connected ZIP launch/);
  const extrasTable = markdown.split('## Extra owner effort versus the already-connected ZIP launch')[1]
    .split('## ')[0];
  for (const service of ['analytics', 'redirects']) {
    const entry = measured.find(candidate => candidate.service === service);
    const row = extrasTable.split('\n').find(line => line.startsWith('| ' + entry.label + ' |'));
    assert.ok(row, service + ' appears in the extra actions table');
    assert.match(row, /\| -?\d+ \| 1 \| 0 \| 0 \| click: UNJUSTIFIED/);
  }
  assert.doesNotMatch(markdown, /compared against the stricter baseline/);
  assert.match(markdown, /not measured/);
  assert.match(markdown, /cannot stand in for owner time/);
  assert.match(markdown, /Unavoidable provider steps recorded separately/);
  assert.match(markdown, /What this report does and does not prove/);
  assert.doesNotMatch(markdown, /gh[pousr]_[A-Za-z0-9]{16,}/);
  assert.doesNotMatch(markdown, /[a-f0-9]{32,}/i);
  assert.equal(assertReportRedacted(report), true);
  assert.doesNotThrow(() => JSON.parse(reportToJson(report)));
});

test('the report refuses an entry with neither a measurement nor a block', () => {
  assert.throws(() => buildFrictionReport({
    zip: { baseline: zipBaseline(), measurement: null },
    services: [{ service: 'analytics', label: 'Visitor insights' }],
    generatedAt: '2026-12-09T12:00:00.000Z'
  }), error => error.code === 'invalid_service_report');
});

test('a measured service with a failed criterion is never reported as a pass', async () => {
  const measured = await measureServiceActivation({ serviceId: 'analytics' });
  const broken = {
    ...measured.summary,
    manual: { ...measured.summary.manual, secrets: 1, unjustified: 1 }
  };
  const parity = compareParity({ baseline: zipBaseline(), candidate: broken });
  assert.equal(parity.verdict, 'fail');
});

test('the redaction guard refuses a report that carries a credential', () => {
  assert.throws(() => assertReportRedacted({
    kind: 'launch-and-own-friction-parity-report',
    leak: 'ghp_' + 'a'.repeat(24)
  }), error => error.code === 'event_carries_credential');
});
