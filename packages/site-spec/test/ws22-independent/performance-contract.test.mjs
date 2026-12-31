// WS22 performance evidence contract and tamper-refusal tests (M4 hub #313,
// work thread #383). Pure offline tests discovered by the site-spec CI job.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as ws22 from '../../src/ws22-independent/index.mjs';
import { ws20 } from '../../src/ws22-independent/repository.mjs';
import * as ws21 from '../../src/ws21-run/index.mjs';

const preview = ws20.composeWs20Preview();
const landingPages = ws22.buildWs22LandingPages(preview);
const clone = value => JSON.parse(JSON.stringify(value));
const liveMatrix = ws21.buildWs21Matrix();

function makeConditions({ toolAvailable = true, runs = 1 } = {}) {
  const policy = ws22.WS22_PERFORMANCE_CONDITIONS_POLICY;
  return {
    tool: 'lighthouse',
    toolAvailable,
    lighthouseVersion: policy.lighthouseVersion,
    formFactor: policy.formFactor,
    screenEmulation: { ...policy.screenEmulation },
    throttlingMethod: policy.throttlingMethod,
    throttling: {
      ...policy.throttling,
      requestLatencyMs: 562.5,
      downloadThroughputKbps: 1474.56,
      uploadThroughputKbps: 675
    },
    runsPerPage: runs,
    server: { ...policy.server },
    recordedAt: '2026-12-30T00:00:00.000Z',
    command: 'npx --yes lighthouse@13.9.1 <loopback-preview-url> --only-categories=performance',
    nodeVersion: 'v24.21.0',
    platform: 'test-platform',
    cpuModel: 'test-cpu',
    browserUserAgent: toolAvailable ? 'Chrome/150.0 Mobile' : 'unavailable',
    networkUserAgent: toolAvailable ? 'Chrome Mobile Lighthouse' : 'unavailable',
    pageSource: 'WS20 local preview bundle served read-only from a loopback temporary directory'
  };
}

function makeRun(overrides = {}) {
  return {
    fetchTime: '2026-12-30T00:00:01.000Z',
    lighthouseVersion: ws22.WS22_PERFORMANCE_CONDITIONS_POLICY.lighthouseVersion,
    lighthousePerformanceScore: 100,
    lcpMs: 900,
    cls: 0,
    fcpMs: 500,
    totalBlockingTimeMs: 0,
    speedIndexMs: 700,
    totalByteWeight: 12000,
    benchmarkIndex: 1500,
    ...overrides
  };
}

function makePage(landing, { runs = [makeRun()], measured = true, unmeasuredReason = null } = {}) {
  if (!measured) {
    const reason = unmeasuredReason ?? 'chromium_unavailable: test records an unmeasured exception';
    return {
      id: landing.id,
      siteId: landing.siteId,
      pageId: landing.pageId,
      urlPath: landing.urlPath,
      localPath: landing.localPath,
      pageSha256: landing.pageSha256,
      measured: false,
      status: 'unmeasured',
      metrics: null,
      checks: null,
      exceptions: [{
        metric: 'measurement',
        measured: null,
        threshold: 'lighthouse-mobile',
        operator: null,
        reason
      }],
      unmeasuredReason: reason,
      runs: []
    };
  }
  const metrics = ws22.summarizePerformanceRuns(runs);
  const checks = ws22.computePerformanceChecks(metrics);
  const exceptions = ws22.computePerformanceExceptions(metrics, checks);
  return {
    id: landing.id,
    siteId: landing.siteId,
    pageId: landing.pageId,
    urlPath: landing.urlPath,
    localPath: landing.localPath,
    pageSha256: landing.pageSha256,
    measured: true,
    status: checks.lighthousePerformance && checks.lcp && checks.cls ? 'pass' : 'exception',
    metrics,
    checks,
    exceptions,
    unmeasuredReason: null,
    runs
  };
}

function makeReport({ pages, conditions = makeConditions(), catalogRevision = liveMatrix.catalogRevision } = {}) {
  const pageList = pages ?? landingPages.map(landing => makePage(landing));
  const summary = ws22.buildWs22PerformanceSummary(pageList);
  const report = {
    schema: ws22.WS22_PERFORMANCE_SCHEMA,
    version: ws22.WS22_PERFORMANCE_VERSION,
    ok: summary.targetMet,
    notice: ws22.WS22_NOTICE,
    catalogRevision,
    matrixDigest: liveMatrix.matrixDigest,
    targets: {
      tool: ws22.WS22_PERFORMANCE_TARGETS.tool,
      lighthousePerformanceMin: ws22.WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin,
      lcpMsMax: ws22.WS22_PERFORMANCE_TARGETS.lcpMsMax,
      clsMax: ws22.WS22_PERFORMANCE_TARGETS.clsMax,
      formFactor: ws22.WS22_PERFORMANCE_TARGETS.formFactor,
      representativePageIds: [...ws22.WS22_PERFORMANCE_TARGETS.representativePageIds]
    },
    conditions,
    pages: pageList,
    exceptions: pageList.flatMap(page => page.exceptions.map(exception => ({ pageId: page.id, ...exception }))),
    summary
  };
  report.performanceDigest = ws22.computeWs22PerformanceDigest(report);
  return report;
}

test('contract pins targets, representative pages, purity and wiring patch boundaries', () => {
  assert.equal(ws22.WS22_SCHEMA, 'launch-and-own/ws22-independent');
  assert.equal(ws22.WS22_VERSION, 1);
  assert.equal(ws22.WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin, 90);
  assert.equal(ws22.WS22_PERFORMANCE_TARGETS.lcpMsMax, 2500);
  assert.equal(ws22.WS22_PERFORMANCE_TARGETS.clsMax, 0.1);
  assert.equal(ws22.WS22_PERFORMANCE_TARGETS.formFactor, 'mobile');
  assert.equal(ws22.WS22_PERFORMANCE_CONDITIONS_POLICY.formFactor, 'mobile');
  assert.equal(ws22.WS22_PERFORMANCE_CONDITIONS_POLICY.throttlingMethod, 'simulate');
  assert.deepEqual(ws22.WS22_REPRESENTATIVE_LANDING_PAGES.map(page => page.id), [
    'industry-nonprofit:index',
    'industry-home-services:index',
    'industry-wellness-creator:index',
    'industry-professional-services:index',
    'site-multi-page-fieldnote:home',
    'site-single-page-signal:home'
  ]);
  assert.equal(ws22.WS22_REVIEW_AREA_IDS.length, 9);
  assert.deepEqual(ws22.WS22_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.deepEqual(ws22.WS22_DEPENDENCIES.packageDependenciesAdded, []);
  assert.equal(ws22.WS22_CONTRACT.boundaries.sharedFilesEdited, false);
  assert.equal(ws22.WS22_CONTRACT.boundaries.productionBehaviorChanged, false);
  assert.equal(ws22.WS22_CONTRACT.boundaries.releaseHandoffSelfApproves, false);
  assert.equal(ws22.WS22_CI_INTEGRATION.ciEditRequired, false);
  assert.ok(ws22.WS22_WIRING_PATCH.some(entry => entry.file === 'packages/site-spec/package.json' && /"ws22"/.test(entry.after)));
  assert.match(ws22.WS22_NOTICE, /not owner release approval/i);
  assert.match(ws22.WS22_HANDOFF_NOTICE, /not granted by this handoff/i);
});

test('landing pages bind to live preview output and reject malformed input', () => {
  assert.equal(landingPages.length, 6);
  for (const landing of landingPages) {
    assert.match(landing.pageSha256, /^[a-f0-9]{64}$/);
    const file = preview.files.find(entry => entry.localPath === landing.localPath);
    assert.ok(file, 'landing page exists in preview: ' + landing.localPath);
    assert.equal(landing.pageSha256, file.sha256);
  }
  assert.throws(() => ws22.buildWs22LandingPages(null), /requires a composed WS20 preview bundle/);
  assert.throws(() => ws22.buildWs22LandingPages({ files: [], config: { sites: [] } }), /Missing representative landing site/);
});

test('metric summary, target checks and exceptions recompute from measured values', () => {
  const twoRuns = [makeRun({ lcpMs: 1000, cls: 0.02 }), makeRun({ lcpMs: 1400, cls: 0.04 })];
  const metrics = ws22.summarizePerformanceRuns(twoRuns);
  assert.equal(metrics.lcpMs, 1200);
  assert.equal(metrics.cls, 0.03);
  assert.equal(metrics.lighthousePerformanceScore, 100);
  assert.deepEqual(ws22.computePerformanceChecks(metrics), { lighthousePerformance: true, lcp: true, cls: true });
  assert.deepEqual(ws22.computePerformanceExceptions(metrics, ws22.computePerformanceChecks(metrics)), []);

  const failing = ws22.summarizePerformanceRuns([makeRun({ lighthousePerformanceScore: 89, lcpMs: 2600, cls: 0.11 })]);
  const checks = ws22.computePerformanceChecks(failing);
  assert.deepEqual(checks, { lighthousePerformance: false, lcp: false, cls: false });
  const exceptions = ws22.computePerformanceExceptions(failing, checks);
  assert.deepEqual(exceptions.map(entry => entry.metric), ['lighthousePerformanceScore', 'lcpMs', 'cls']);
  assert.equal(exceptions[1].reason, 'measured_above_target');
  assert.equal(exceptions[0].measured, 89);
  assert.equal(exceptions[0].threshold, 90);
  assert.throws(() => ws22.summarizePerformanceRuns([]), /at least one measured run/);
  assert.throws(() => ws22.summarizePerformanceRuns([{ lcpMs: 1 }]), /numeric/);
  assert.throws(() => ws22.computePerformanceChecks({ lcpMs: 1 }), /requires numeric/);
});

test('valid measured report passes validation and digest is deterministic', () => {
  const report = makeReport();
  const validation = ws22.validateWs22PerformanceReport(report, {
    expectedCatalogRevision: liveMatrix.catalogRevision,
    expectedMatrixDigest: liveMatrix.matrixDigest,
    expectedLandingPages: landingPages
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.targetMet, true);
  assert.equal(validation.summary.passCount, 6);
  assert.equal(validation.summary.exceptionCount, 0);
  assert.equal(validation.summary.unmeasuredCount, 0);
  assert.equal(validation.summary.status, 'target-met');
  assert.equal(validation.performanceDigest, report.performanceDigest);
  assert.equal(ws22.computeWs22PerformanceDigest(clone(report)), report.performanceDigest);
  assert.equal(report.pages.every(page => page.status === 'pass' && page.exceptions.length === 0), true);
  assert.match(ws22.formatWs22PerformanceSummary(report), /TARGET MET/);
});

test('medians just past a target are never rounded into a pass', () => {
  const runs = [
    makeRun({ lighthousePerformanceScore: 89, lcpMs: 2500, cls: 0.1 }),
    makeRun({ lighthousePerformanceScore: 90, lcpMs: 2500.008, cls: 0.10008 })
  ];
  const report = makeReport({
    pages: landingPages.map(landing => makePage(landing, { runs })),
    conditions: makeConditions({ runs: 2 })
  });
  const validation = ws22.validateWs22PerformanceReport(report);
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.targetMet, false);
  assert.deepEqual(report.pages[0].checks, { lighthousePerformance: false, lcp: false, cls: false });
  assert.equal(report.pages[0].metrics.lighthousePerformanceScore, 89.5);
});

test('valid report with measured exceptions is honest and never target-met', () => {
  const slow = [makeRun({ lighthousePerformanceScore: 72, lcpMs: 3200, cls: 0.18 })];
  const report = makeReport({
    pages: landingPages.map((landing, index) => makePage(landing, index === 0 ? { runs: slow } : {}))
  });
  const validation = ws22.validateWs22PerformanceReport(report, {
    expectedCatalogRevision: liveMatrix.catalogRevision,
    expectedLandingPages: landingPages
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.targetMet, false);
  assert.equal(validation.summary.passCount, 5);
  assert.equal(validation.summary.exceptionCount, 1);
  assert.equal(validation.summary.status, 'exceptions-recorded');
  assert.equal(validation.exceptions.length, 3);
  assert.equal(validation.exceptions.every(entry => entry.pageId === 'industry-nonprofit:index'), true);
  assert.equal(report.ok, false);
  assert.match(ws22.formatWs22PerformanceSummary(report), /EXCEPTIONS RECORDED/);
});

test('unmeasured pages record explicit exceptions and never claim metrics', () => {
  const report = makeReport({
    conditions: makeConditions({ toolAvailable: false }),
    pages: landingPages.map(landing => makePage(landing, { measured: false }))
  });
  const validation = ws22.validateWs22PerformanceReport(report);
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.targetMet, false);
  assert.equal(validation.summary.unmeasuredCount, 6);
  assert.equal(validation.summary.passCount, 0);
  assert.equal(validation.exceptions.length, 6);
  assert.equal(validation.exceptions.every(entry => entry.metric === 'measurement' && entry.measured === null), true);
  for (const page of report.pages) {
    assert.equal(page.status, 'unmeasured');
    assert.equal(page.metrics, null);
    assert.equal(page.checks, null);
    assert.deepEqual(page.runs, []);
  }
  assert.match(ws22.formatWs22PerformanceSummary(report), /unmeasured/);
});

test('validator refuses forged passes, tampered evidence, stale bindings and callbacks', () => {
  const valid = makeReport();

  const forged = clone(valid);
  forged.pages[0].checks.lcp = true;
  forged.pages[0].checks.lighthousePerformance = true;
  forged.pages[0].checks.cls = true;
  forged.pages[0].metrics.lcpMs = 9000;
  forged.pages[0].runs[0].lcpMs = 9000;
  forged.performanceDigest = ws22.computeWs22PerformanceDigest(forged);
  const forgedResult = ws22.validateWs22PerformanceReport(forged);
  assert.equal(forgedResult.ok, false);
  assert.ok(forgedResult.errors.some(entry => entry.code === 'performance_checks_mismatch'));

  const forgedPass = clone(valid);
  forgedPass.pages[0].metrics = { ...forgedPass.pages[0].metrics, lcpMs: 2600 };
  forgedPass.pages[0].runs[0].lcpMs = 2600;
  const recomputed = ws22.summarizePerformanceRuns(forgedPass.pages[0].runs);
  forgedPass.pages[0].metrics = recomputed;
  forgedPass.pages[0].checks = { lighthousePerformance: true, lcp: true, cls: true };
  forgedPass.pages[0].status = 'pass';
  forgedPass.pages[0].exceptions = [];
  forgedPass.exceptions = [];
  forgedPass.summary = ws22.buildWs22PerformanceSummary(forgedPass.pages);
  forgedPass.ok = forgedPass.summary.targetMet;
  forgedPass.performanceDigest = ws22.computeWs22PerformanceDigest(forgedPass);
  const forgedPassResult = ws22.validateWs22PerformanceReport(forgedPass);
  assert.equal(forgedPassResult.ok, false);
  assert.ok(forgedPassResult.errors.some(entry => entry.code === 'forged_performance_pass'));

  const tamperedDigest = clone(valid);
  tamperedDigest.pages[0].metrics.lcpMs += 1;
  const digestResult = ws22.validateWs22PerformanceReport(tamperedDigest);
  assert.equal(digestResult.ok, false);
  assert.ok(digestResult.errors.some(entry => entry.code === 'performance_digest_mismatch'));

  const stalePage = clone(valid);
  stalePage.pages[0].pageSha256 = '0'.repeat(64);
  stalePage.performanceDigest = ws22.computeWs22PerformanceDigest(stalePage);
  const stalePageResult = ws22.validateWs22PerformanceReport(stalePage, { expectedLandingPages: landingPages });
  assert.equal(stalePageResult.ok, false);
  assert.ok(stalePageResult.errors.some(entry => entry.code === 'stale_landing_page'));

  const staleRevision = clone(valid);
  staleRevision.catalogRevision = { ...staleRevision.catalogRevision, ws20PreviewDigest: '0'.repeat(64) };
  staleRevision.performanceDigest = ws22.computeWs22PerformanceDigest(staleRevision);
  const staleResult = ws22.validateWs22PerformanceReport(staleRevision, {
    expectedCatalogRevision: liveMatrix.catalogRevision
  });
  assert.equal(staleResult.ok, false);
  assert.ok(staleResult.errors.some(entry => entry.code === 'stale_catalog_revision'));

  const wrongConditions = clone(valid);
  wrongConditions.conditions.formFactor = 'desktop';
  wrongConditions.conditions.throttling.rttMs = 1;
  wrongConditions.performanceDigest = ws22.computeWs22PerformanceDigest(wrongConditions);
  const conditionResult = ws22.validateWs22PerformanceReport(wrongConditions);
  assert.equal(conditionResult.ok, false);
  assert.ok(conditionResult.errors.some(entry => entry.code === 'invalid_form_factor'));
  assert.ok(conditionResult.errors.some(entry => entry.code === 'invalid_throttling_profile'));

  const claimedMeasured = clone(valid);
  claimedMeasured.conditions = makeConditions({ toolAvailable: false });
  claimedMeasured.performanceDigest = ws22.computeWs22PerformanceDigest(claimedMeasured);
  const claimedResult = ws22.validateWs22PerformanceReport(claimedMeasured);
  assert.equal(claimedResult.ok, false);
  assert.ok(claimedResult.errors.some(entry => entry.code === 'measured_without_tool'));

  const unmeasuredPass = clone(valid);
  unmeasuredPass.pages[0] = makePage(landingPages[0], { measured: false });
  unmeasuredPass.pages[0].status = 'pass';
  unmeasuredPass.pages[0].metrics = { lcpMs: 100 };
  unmeasuredPass.exceptions = [];
  unmeasuredPass.performanceDigest = ws22.computeWs22PerformanceDigest(unmeasuredPass);
  const unmeasuredResult = ws22.validateWs22PerformanceReport(unmeasuredPass);
  assert.equal(unmeasuredResult.ok, false);
  assert.ok(unmeasuredResult.errors.some(entry => entry.code === 'unmeasured_metrics_claimed'));
  assert.ok(unmeasuredResult.errors.some(entry => entry.code === 'unmeasured_status_mismatch'));

  const leaked = clone(valid);
  leaked.note = 'scopeKey';
  leaked.performanceDigest = ws22.computeWs22PerformanceDigest(leaked);
  const leakedResult = ws22.validateWs22PerformanceReport(leaked);
  assert.equal(leakedResult.ok, false);
  assert.ok(leakedResult.errors.some(entry => entry.code === 'scope_key_leak'));

  let calls = 0;
  assert.throws(() => ws22.validateWs22PerformanceReport(valid, {
    onValid: () => { calls += 1; }
  }), /Unknown validateWs22PerformanceReport option/);
  assert.equal(calls, 0);
});
