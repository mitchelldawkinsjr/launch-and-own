// WS1 baseline verification.
//
// This test keeps the inventory honest against the repository it describes. It
// checks real files, real exports, the committed Worker scope config, the release
// matrix and independent journey observations. It does not call a provider and
// does not change any runtime behavior.
//
// Run: node --test tests/ws1-baseline-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASELINE_VERSION,
  BASELINE_DATE,
  BASELINE_COMMIT,
  METHODOLOGY,
  STATUS_VOCABULARY,
  SERVICES,
  ZIP_LAUNCH,
  SCOPE_BASELINE,
  CONFIG_OBSERVATIONS,
  DOCUMENTATION_DRIFT,
  MEASUREMENT_GAPS,
  DUPLICATE_PATH_AUDIT,
  BOUNDARIES,
  deriveJourneyCounts,
  primaryJourney,
  summarizeService,
  summarizeBaseline,
  renderMarkdownSummary,
  findService
} from '../src/ws1-baseline/inventory.mjs';
import { runZipOwnerTrace } from './fixtures/ws1-baseline/zip-trace.mjs';
import { FUNNEL_STEPS } from '../onboarding/funnel-analytics.mjs';
import { TOOLKIT_CAPABILITY_STATES } from '../pipeline/toolkit-capabilities.mjs';
import { validateDistributionMatrix } from '../distribution/release-gates.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixturePath = join(ROOT, 'tests/fixtures/ws1-baseline/journey-observations.json');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const wrangler = JSON.parse(readFileSync(join(ROOT, 'onboarding/wrangler.jsonc'), 'utf8'));
const matrix = JSON.parse(readFileSync(join(ROOT, 'distribution/release-matrix.json'), 'utf8'));

const EXPECTED_SERVICES = [
  'zip_launch', 'forms', 'domain', 'redirects', 'email_routing', 'analytics', 'previews', 'assistant'
];
const EVIDENCE_URL = /^https:\/\/github\.com\/mitchelldawkinsjr\/launch-and-own\/(?:issues|pull)\/\d+(?:#issuecomment-\d+)?$/;
const SOURCE_EXPORT = name => ({
  declaration: new RegExp('export\\s+(?:async\\s+)?(?:function|const|let|class|var)\\s+' + name + '\\b'),
  list: new RegExp('export\\s*\\{[^}]*\\b' + name + '\\b[^}]*\\}')
});
const text = path => readFileSync(join(ROOT, path), 'utf8');

function exportedSymbols(path) {
  const source = text(path);
  return {
    source,
    has(name) {
      if (name === 'default') return /export\s+default\b/.test(source);
      const patterns = SOURCE_EXPORT(name);
      return patterns.declaration.test(source) || patterns.list.test(source);
    }
  };
}

test('baseline metadata is present and versioned', () => {
  assert.equal(BASELINE_VERSION, 1);
  assert.match(BASELINE_DATE, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(BASELINE_COMMIT, /^[a-f0-9]{40}$/);
  assert.equal(fixture.baselineCommit, BASELINE_COMMIT);
  assert.equal(fixture.v, BASELINE_VERSION);
  assert.equal(fixture.recordedAt, BASELINE_DATE);
  for (const key of ['subject', 'click', 'providerApproval', 'manualInput', 'system', 'effort', 'repeatUse', 'excluded', 'shared', 'ceiling'])
    assert.ok(typeof METHODOLOGY[key] === 'string' && METHODOLOGY[key].length > 10, 'missing methodology: ' + key);
});

test('all eight capabilities are covered exactly once', () => {
  assert.deepEqual(SERVICES.map(service => service.id), EXPECTED_SERVICES);
  assert.equal(new Set(SERVICES.map(service => service.id)).size, SERVICES.length);
});

test('status uses the declared vocabulary and never overclaims a release', () => {
  const { implementation, availability, verification, capability } = STATUS_VOCABULARY;
  for (const service of SERVICES) {
    assert.ok(implementation.includes(service.status.implementation), service.id + ': implementation');
    assert.ok(availability.includes(service.status.availability), service.id + ': availability');
    assert.ok(verification.includes(service.status.verification), service.id + ': verification');
    assert.ok(capability.includes(service.status.capability), service.id + ': capability');
    assert.ok(TOOLKIT_CAPABILITY_STATES.includes(service.status.capability), service.id + ': toolkit capability');

    if (service.status.availability !== 'hosted_beta') {
      assert.equal(service.status.availability, 'not_available',
        service.id + ': only ZIP is a matrix-backed hosted surface at baseline');
    }
    if (!['hosted_beta', 'external_beta', 'public'].includes(service.status.availability)) {
      assert.ok(['ci_only', 'not_tested'].includes(service.status.verification),
        service.id + ': a non-released service cannot claim live verification');
    }
    if (service.status.availability === 'hosted_beta') {
      assert.ok(['owner_live', 'independent_live'].includes(service.status.verification),
        service.id + ': hosted beta requires live evidence');
    }
  }
});

test('release matrix is valid and the ZIP and assistant claims match it', () => {
  assert.deepEqual(validateDistributionMatrix(matrix), []);
  const compare = (service, surface) => {
    assert.equal(service.status.implementation, surface.implementation, service.id + ': implementation');
    assert.equal(service.status.availability, surface.access, service.id + ': access');
    assert.equal(service.status.verification, surface.verification, service.id + ': verification');
  };
  compare(findService('zip_launch'), matrix.surfaces.browser_zip);
  compare(findService('assistant'), matrix.surfaces.customer_owned_assistant);

  assert.deepEqual(
    {
      implementation: fixture.releaseExpectations.zip_launch.implementation,
      availability: fixture.releaseExpectations.zip_launch.availability,
      verification: fixture.releaseExpectations.zip_launch.verification
    },
    {
      implementation: matrix.surfaces.browser_zip.implementation,
      availability: matrix.surfaces.browser_zip.access,
      verification: matrix.surfaces.browser_zip.verification
    }
  );
  assert.deepEqual(
    {
      implementation: fixture.releaseExpectations.assistant.implementation,
      availability: fixture.releaseExpectations.assistant.availability,
      verification: fixture.releaseExpectations.assistant.verification
    },
    {
      implementation: matrix.surfaces.customer_owned_assistant.implementation,
      availability: matrix.surfaces.customer_owned_assistant.access,
      verification: matrix.surfaces.customer_owned_assistant.verification
    }
  );
});

test('every service has a complete, unique and evidence-backed journey', () => {
  const stepIds = new Set();
  for (const service of SERVICES) {
    assert.ok(Object.keys(service.journeys).length >= 2,
      service.id + ': needs a primary and at least one alternate/recorded journey');
    const primary = primaryJourney(service);
    assert.ok(primary.counts.effort > 0 || service.id === 'analytics',
      service.id + ': primary journey has no owner effort');

    for (const [journeyKey, entry] of Object.entries(service.journeys)) {
      if (journeyKey === 'primary') continue;
      assert.ok(entry && Array.isArray(entry.steps) && entry.steps.length > 0,
        service.id + '.' + journeyKey + ': empty journey');
      for (const item of entry.steps) {
        assert.ok(['click', 'provider-approval', 'manual-input', 'system'].includes(item.kind),
          service.id + '.' + journeyKey + ': unknown step kind ' + item.kind);
        assert.equal(typeof item.required, 'boolean', service.id + '.' + journeyKey + ': required flag');
        assert.ok(!stepIds.has(item.id), 'duplicate step id: ' + item.id);
        stepIds.add(item.id);
        assert.ok(Array.isArray(item.evidence) && item.evidence.length > 0,
          item.id + ': evidence is required');
        for (const path of item.evidence) {
          assert.ok(existsSync(join(ROOT, path)), item.id + ': missing evidence ' + path);
        }
      }
    }

    for (const required of service.parity.mustPreserve)
      assert.ok(typeof required === 'string' && required.length > 10, service.id + ': empty parity requirement');
    assert.ok(service.parity.mustPreserve.length >= 2, service.id + ': parity requirements');
    assert.ok(service.contractNeeds.ws2.length >= 1, service.id + ': WS2 contract needs');
    assert.ok(service.contractNeeds.ws3.length >= 1, service.id + ': WS3 contract needs');
    assert.ok(service.errors.length >= 1, service.id + ': recorded errors');
    assert.ok(service.gaps.length >= 1, service.id + ': recorded gaps');
    for (const url of service.evidenceUrls)
      assert.match(url, EVIDENCE_URL, service.id + ': unsafe or non-product evidence URL');
    for (const evidence of service.evidence) {
      assert.ok(existsSync(join(ROOT, evidence.path)), service.id + ': missing evidence doc ' + evidence.path);
      assert.ok(evidence.claim.length > 10, service.id + ': empty evidence claim');
    }
  }
});

test('declared counts match independent journey observations', () => {
  for (const [key, expected] of Object.entries(fixture.journeys)) {
    const [serviceId, ...rest] = key.split('.');
    const journeyKey = rest.join('.');
    const service = findService(serviceId);
    assert.ok(service, 'unknown fixture service: ' + serviceId);
    const entry = service.journeys[journeyKey];
    assert.ok(entry, 'unknown fixture journey: ' + key);
    const counts = deriveJourneyCounts(entry);
    for (const field of ['requiredClicks', 'providerApprovals', 'manualInputs', 'effort']) {
      assert.equal(counts[field], expected[field], key + ': ' + field);
    }
    if ('optionalClicks' in expected)
      assert.equal(counts.optionalClicks, expected.optionalClicks, key + ': optionalClicks');
    if ('conditionalClicks' in expected)
      assert.equal(counts.conditionalClicks, expected.conditionalClicks, key + ': conditionalClicks');
  }
});

test('parity ceilings are exact and only document measured alternates', () => {
  for (const service of SERVICES) {
    const primary = primaryJourney(service);
    assert.ok(service.parity.ceilings[primary.key],
      service.id + ': the primary journey must publish a ceiling');
    assert.ok(Array.isArray(service.parity.allowedAlternates), service.id + ': allowedAlternates must be an array');

    for (const [journeyKey, ceiling] of Object.entries(service.parity.ceilings)) {
      const entry = service.journeys[journeyKey];
      assert.ok(entry, service.id + ': ceiling references an unknown journey ' + journeyKey);
      const counts = deriveJourneyCounts(entry);
      const alternates = service.parity.allowedAlternates.filter(item => item.journey === journeyKey);
      const allowance = kind => alternates
        .filter(item => item.kind === kind)
        .reduce((total, item) => total + item.count, 0);

      assert.equal(ceiling.clicks, counts.requiredClicks + allowance('click'),
        service.id + '.' + journeyKey + ': clicks ceiling must equal measured required clicks plus declared alternates');
      assert.equal(ceiling.providerApprovals, counts.providerApprovals + allowance('provider-approval'),
        service.id + '.' + journeyKey + ': provider-approval ceiling is not exact');
      assert.equal(ceiling.manualInputs, counts.manualInputs + allowance('manual-input'),
        service.id + '.' + journeyKey + ': manual-input ceiling is not exact');
      assert.equal(ceiling.effort, ceiling.clicks + ceiling.providerApprovals + ceiling.manualInputs,
        service.id + '.' + journeyKey + ': effort must be the sum of the ceiling');

      if (Object.hasOwn(ceiling, 'conditionalClicks')) {
        const conditional = entry.steps.filter(step => step.kind === 'click' && step.conditional === true).length;
        assert.equal(ceiling.conditionalClicks, conditional,
          service.id + '.' + journeyKey + ': conditional clicks must be measured separately');
      }
    }

    for (const alternate of service.parity.allowedAlternates) {
      assert.ok(service.journeys[alternate.journey], service.id + ': alternate references an unknown journey');
      assert.ok(['click', 'provider-approval', 'manual-input'].includes(alternate.kind), service.id + ': alternate kind');
      assert.ok(Number.isSafeInteger(alternate.count) && alternate.count > 0, service.id + ': alternate count');
      assert.ok(alternate.reason.length > 10, service.id + ': alternate reason');
    }
  }
});

test('every referenced reusable module and test exists and exports what is claimed', () => {
  const seen = new Set();
  for (const service of SERVICES) {
    assert.ok(service.modules.length >= 1, service.id + ': no reusable modules');
    for (const module of service.modules) {
      assert.ok(existsSync(join(ROOT, module.path)), service.id + ': missing module ' + module.path);
      assert.ok(existsSync(join(ROOT, module.test)), service.id + ': missing module test ' + module.test);
      const symbols = exportedSymbols(module.path);
      for (const name of module.exports) {
        assert.ok(symbols.has(name), module.path + ': does not export ' + name);
      }
      seen.add(module.path);
    }
  }
  assert.ok(seen.size >= 25, 'the baseline should reference the real reusable module set');
  for (const path of ['pipeline/provision-site.mjs', 'onboarding/website-zip.mjs', 'pipeline/domain-approval-review.mjs',
    'pipeline/approved-extension-consumer.mjs', 'pipeline/pages-pr-preview.mjs', 'onboarding/assistant-setup.mjs']) {
    assert.ok(seen.has(path), 'cross-cutting module missing from inventory: ' + path);
  }
});

test('committed Cloudflare scopes exactly match the recorded baseline', () => {
  const list = value => String(value || '').trim().split(/\s+/).filter(Boolean).sort();
  assert.deepEqual(list(wrangler.vars.CF_SCOPES), [...SCOPE_BASELINE.cloudflare.base].sort());
  assert.deepEqual(list(wrangler.vars.CF_FORMS_SCOPES), [...SCOPE_BASELINE.cloudflare.incrementalForms].sort());
  assert.deepEqual(list(wrangler.vars.CF_ASSISTANT_SCOPES), [...SCOPE_BASELINE.cloudflare.incrementalAssistant].sort());

  const base = new Set(SCOPE_BASELINE.cloudflare.base);
  for (const scope of SCOPE_BASELINE.cloudflare.incrementalForms)
    assert.ok(!base.has(scope), 'forms scope must stay incremental: ' + scope);
  for (const scope of SCOPE_BASELINE.cloudflare.incrementalAssistant)
    assert.ok(!base.has(scope), 'assistant scope must stay incremental: ' + scope);

  assert.equal(SCOPE_BASELINE.durableCentralCredentials, false);
  assert.match(SCOPE_BASELINE.tokenStorage, /encrypted/i);
});

test('config drift observations match the committed Worker config', () => {
  assert.ok(CONFIG_OBSERVATIONS.length >= 5);
  for (const observation of CONFIG_OBSERVATIONS) {
    assert.equal(wrangler.vars[observation.key], observation.observed,
      observation.key + ': recorded observation is stale');
    assert.ok(observation.documentedExpectation.length > 10, observation.key + ': expectation');
    assert.ok(observation.risk.length > 10, observation.key + ': risk');
    for (const source of observation.sources)
      assert.ok(existsSync(join(ROOT, source)), observation.key + ': missing source ' + source);
  }

  // A committed option gate may disagree with its documented expectation, so
  // every OPTION_*_ENABLED var must appear in the drift record. This keeps a
  // newly added gate from silently escaping the baseline.
  const committedGates = Object.keys(wrangler.vars)
    .filter(key => key.startsWith('OPTION_') && key.endsWith('_ENABLED'));
  assert.ok(committedGates.length >= 8, 'expected the known option gate set in wrangler.jsonc');
  const observedGates = new Set(CONFIG_OBSERVATIONS.map(observation => observation.key));
  for (const gate of committedGates)
    assert.ok(observedGates.has(gate), 'committed gate missing from CONFIG_OBSERVATIONS: ' + gate);
});

test('documentation drift is real and still present in the cited files', () => {
  assert.ok(DOCUMENTATION_DRIFT.length >= 2);
  for (const drift of DOCUMENTATION_DRIFT) {
    assert.ok(existsSync(join(ROOT, drift.assert.file)), drift.id + ': missing file');
    assert.ok(text(drift.assert.file).includes(drift.assert.includes),
      drift.id + ': the cited claim is no longer present; re-check the drift record');
    assert.ok(text(drift.claimFile).includes(drift.claimText), drift.id + ': claim file mismatch');
    assert.ok(drift.implementation.length > 10 && drift.impact.length > 10, drift.id + ': incomplete drift record');
  }

  // The approved hosted ZIP path must stay one atomic commit; the per-file
  // initializer belongs to the unapproved/operator path.
  const provision = text('pipeline/provision-site.mjs');
  assert.match(provision, /approved\.files\?pinImportedCommit:pinApprovedCommit/);
  const imported = text('pipeline/provision-imported-site.mjs');
  assert.match(imported, /createCommitOnBranch/);
  assert.match(imported, /expectedHeadOid/);
  assert.ok(!DOCUMENTATION_DRIFT.some(entry => entry.id === 'zip-atomic-commit'),
    'the approved ZIP atomic-commit claim is accurate and must not be recorded as drift');
});

test('funnel measurement gaps match the implemented funnel steps', () => {
  const funnelGap = MEASUREMENT_GAPS.find(gap => gap.id === 'funnel-steps');
  assert.ok(funnelGap);
  assert.deepEqual([...funnelGap.observed].sort(), [...FUNNEL_STEPS].sort());
  for (const missing of funnelGap.missing)
    assert.ok(!FUNNEL_STEPS.includes(missing), 'funnel now records ' + missing + '; update the baseline');
  assert.ok(MEASUREMENT_GAPS.some(gap => gap.id === 'timing'));
  const traceGap = MEASUREMENT_GAPS.find(gap => gap.id === 'mock-trace-scope');
  assert.ok(traceGap);
  assert.ok(existsSync(join(ROOT, traceGap.source)));
  assert.ok(traceGap.missing.some(item => /Pages build/i.test(item)));
});

test('no duplicate implementation path is recorded', () => {
  assert.ok(DUPLICATE_PATH_AUDIT.length >= 3);
  const primaries = new Set();
  for (const entry of DUPLICATE_PATH_AUDIT) {
    assert.ok(!primaries.has(entry.primary), 'duplicate primary path: ' + entry.primary);
    primaries.add(entry.primary);
    assert.deepEqual(entry.duplicates, [], entry.capability + ': unresolved duplicate path');
    for (const candidate of [entry.primary, ...entry.reuse]) {
      const paths = candidate.match(/[\w./-]+\.mjs/g) ?? [];
      assert.ok(paths.length > 0, entry.capability + ': no module path in ' + candidate);
      for (const path of paths)
        assert.ok(existsSync(join(ROOT, path)), entry.capability + ': missing module ' + path);
    }
  }

  const assistant = text('assistant/edit-flow.mjs');
  assert.match(assistant, /from '\.\.\/imported\/edits\.mjs'/);
  assert.match(assistant, /from '\.\.\/imported\/pull-request\.mjs'/);
  assert.match(assistant, /from '\.\.\/pipeline\/merge-approved-pr\.mjs'/);
  assert.doesNotMatch(assistant, /applyWebsite/);

  const launch = text('pipeline/launch-site.mjs');
  assert.match(launch, /from "\.\/provision-site\.mjs"/);
  assert.match(launch, /from "\.\/verify-site\.mjs"/);
});

test('ZIP provider mutation shape matches the observation fixture', () => {
  const observed = fixture.providerMutations['zip_launch.five_file_fresh_site_with_analytics'];
  assert.equal(ZIP_LAUNCH.providerMutations.writesForFiveFileZip, observed.valueWrites);
  assert.equal(observed.operations.length, observed.valueWrites);
  assert.equal(observed.operations.filter(op => op.includes('createCommitOnBranch')).length,
    observed.githubFileCommitMutations);
  assert.equal(observed.filesBundledInCommit, 5);
  for (const operation of observed.operations)
    assert.ok(ZIP_LAUNCH.providerMutations.observedForFiveFileZip.some(text => text.includes(operation.split(' ')[0])),
      'inventory does not describe provider operation ' + operation);
  assert.match(ZIP_LAUNCH.providerMutations.note, /one createCommitOnBranch mutation/i);
  assert.match(ZIP_LAUNCH.providerMutations.note, /expectedHeadOid/);
});

test('reproducible ZIP-on trace records actions and background completion', async () => {
  const trace = await runZipOwnerTrace();
  const expected = fixture.recordings['zip_launch.reproducible_trace'];
  assert.equal(expected.usesZip, true);
  assert.equal(trace.zipEnabled, true);
  for (const field of ['requiredClicks', 'optionalClicks', 'conditionalClicks', 'providerApprovals', 'manualInputs', 'effort'])
    assert.equal(trace.counts[field], expected[field], 'trace count ' + field);
  assert.deepEqual(trace.background, {
    statusAfterApprove: 'pending_deployment',
    statusAfterScheduledRun: 'live',
    pendingWithoutProgression: true,
    liveWithoutProgression: true
  });

  const primary = primaryJourney(findService('zip_launch')).counts;
  assert.equal(trace.counts.requiredClicks, primary.requiredClicks);
  assert.equal(trace.counts.providerApprovals, primary.providerApprovals);
  assert.equal(trace.counts.manualInputs, primary.manualInputs);
  assert.equal(trace.counts.effort, primary.effort);
  assert.equal(trace.counts.conditionalClicks, 2);

  const required = trace.actions.filter(action => action.required === true);
  const recorded = required.filter(action => action.provenance === 'recorded');
  const sourceDerived = required.filter(action => action.provenance === 'source-derived');
  assert.ok(recorded.length >= 5, 'the trace must perform real owner requests');
  assert.ok(sourceDerived.length >= 1, 'provider/UI actions bypassed by the mock must be declared');
  assert.ok(trace.actions.some(action => action.provenance === 'recorded' && action.id === 'zip.approve'));
  assert.ok(trace.actions.some(action => action.provenance === 'recorded' && action.id === 'zip.open-private-preview'));
  assert.ok(trace.actions.filter(action => action.conditional === true).every(action => action.provenance === 'source-derived'));
  assert.equal(trace.provenance.recorded + trace.provenance.sourceDerived, trace.actions.length);
  assert.ok(trace.provenance.recorded >= 10 && trace.provenance.sourceDerived >= 5);
  assert.ok(trace.unobserved.length >= 1, 'production provider behavior must be declared unobserved');
  assert.ok(trace.unobserved.some(item => /Pages build/i.test(item)));

  assert.equal(trace.providerCalls.repoCreates, 1);
  assert.equal(trace.providerCalls.fileCommitMutations, 1);
  assert.equal(trace.providerCalls.fileAdditions, 5);
  assert.equal(trace.providerCalls.rumCreates, 1);
  assert.equal(trace.providerCalls.pagesCreates, 1);
  const writeCalls = trace.providerCalls.repoCreates + trace.providerCalls.fileCommitMutations
    + trace.providerCalls.rumCreates + trace.providerCalls.pagesCreates;
  assert.equal(writeCalls, ZIP_LAUNCH.providerMutations.writesForFiveFileZip);
  assert.equal(trace.files.length, 5);
});

test('the generated-site browser mock is not cited as ZIP evidence', () => {
  const recording = fixture.recordings['generated_site.browser_mock'];
  assert.equal(recording.usesZip, false);
  assert.equal(recording.source, 'tests/onboarding-mock.spec.mjs');
  assert.equal(recording.requiredClicks, 5);
  assert.equal(recording.optionalClicks, 0);
  assert.match(recording.note, /page\.goto/,
    'the recording must state that the preview was not clicked');
  const mockJourney = findService('zip_launch').journeys.generated_site_mock;
  const counts = deriveJourneyCounts(mockJourney);
  assert.equal(counts.requiredClicks, recording.requiredClicks);
  assert.equal(counts.optionalClicks, recording.optionalClicks);
  assert.equal(counts.manualInputs, recording.manualInputs);
  assert.equal(counts.effort, 7);
  const spec = text('tests/onboarding-mock.spec.mjs');
  assert.match(spec, /withServer\(false/, 'the consent mock must be generated-site only');
  assert.match(spec, /withServer\(true/, 'ZIP-on coverage must be present');
  const zipOnTest = spec.slice(spec.indexOf('ZIP-on landing'), spec.indexOf('mocked consent reaches preview'));
  assert.match(zipOnTest, /Bring my website/);
  assert.doesNotMatch(zipOnTest, /Approve and create website/,
    'the ZIP-on browser test only checks landing copy; it is not a ZIP launch trace');
  assert.ok(fixture.recordings['zip_launch.reproducible_trace'], 'a real ZIP trace must be recorded separately');
});

test('preview activation keeps Access review outside owner effort', () => {
  const service = findService('previews');
  const counts = primaryJourney(service).counts;
  assert.equal(counts.requiredClicks, 2);
  assert.equal(counts.manualInputs, 1);
  assert.equal(counts.effort, 3);
  assert.ok(service.activationDependencies.some(item => /Access/i.test(item)));
  assert.ok(!service.journeys.first_time_owner.steps.some(step => /access review/i.test(step.label)),
    'Access review is a dependency, not an owner action');
});

test('assistant install form records the installation id input', () => {
  const steps = findService('assistant').journeys.first_time_owner_hosted_bootstrap.steps;
  const installInput = steps.find(step => step.id === 'assistant.install-ids');
  assert.ok(installInput, 'the install form id entry must be recorded separately');
  assert.equal(installInput.kind, 'manual-input');
  assert.equal(installInput.required, true);
  const approval = steps.find(step => step.id === 'assistant.github-app-install');
  assert.equal(approval.kind, 'provider-approval');
  const save = steps.find(step => step.id === 'assistant.install-save');
  assert.equal(save.kind, 'click');
});

test('baseline boundaries and ownership map are explicit', () => {
  assert.ok(BOUNDARIES.ws1Owns.length >= 1);
  assert.ok(BOUNDARIES.ws2Owns.length >= 1);
  assert.ok(BOUNDARIES.ws3Owns.length >= 1);
  assert.ok(BOUNDARIES.notModified.some(line => /No shared route/i.test(line)));
  for (const key of ['issue83', 'issue165', 'issue2'])
    assert.ok(typeof BOUNDARIES.coordination[key] === 'string' && BOUNDARIES.coordination[key].length > 10);
});

test('the baseline contains no credential or secret material', () => {
  const serialized = JSON.stringify({ SERVICES, SCOPE_BASELINE, CONFIG_OBSERVATIONS, DOCUMENTATION_DRIFT });
  assert.doesNotMatch(serialized, /gh[pousr]_[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(serialized, /github_pat_[A-Za-z0-9_]{20,}/);
  assert.doesNotMatch(serialized, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(serialized, /(?:client_secret|token_encryption_key|api_token)\s*[:=]\s*["'][^"']+/i);
  assert.doesNotMatch(serialized, /Bearer\s+[A-Za-z0-9._-]{20,}/);
});

test('summary output is stable and useful for WS2', () => {
  const summary = summarizeBaseline();
  assert.equal(summary.version, 1);
  assert.equal(summary.serviceCount, EXPECTED_SERVICES.length);
  assert.equal(summary.services.length, EXPECTED_SERVICES.length);
  assert.deepEqual(summary.hostedBeta, ['zip_launch']);
  assert.equal(summary.notAvailable.length, 7);
  assert.ok(summary.totalPrimaryEffort > 0);

  const table = renderMarkdownSummary();
  const lines = table.split('\n');
  assert.equal(lines.length, EXPECTED_SERVICES.length + 2);
  assert.match(lines[0], /Service/);
  assert.match(lines[1], /---/);
  for (const id of EXPECTED_SERVICES)
    assert.ok(table.includes(id), 'summary missing ' + id);

  for (const service of SERVICES)
    assert.deepEqual(summarizeService(service).id, service.id);
});
