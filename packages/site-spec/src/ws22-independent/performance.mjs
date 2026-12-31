// WS22 mobile performance evidence contract and validator (M4 hub #313).
//
// Pure ESM: builds the six representative landing page bindings from the live
// WS20 local preview, recomputes pass/exception status from measured Lighthouse
// values under recorded mobile simulated-throttling conditions and refuses
// stale, substituted, forged or unmeasured-as-pass evidence. No Node built-ins,
// DOM globals or network calls.

import {
  WS22_LIMITS,
  WS22_NOTICE,
  WS22_PERFORMANCE_CONDITIONS_POLICY,
  WS22_PERFORMANCE_SCHEMA,
  WS22_PERFORMANCE_TARGETS,
  WS22_PERFORMANCE_VERSION,
  WS22_REPRESENTATIVE_LANDING_PAGES
} from './contract.mjs';
import { ws2 } from './repository.mjs';
import {
  boundedString,
  canonicalJson,
  checkOptions,
  digestText,
  finalizeValidation,
  freezeDeep,
  isFiniteNumber,
  isHex64,
  isPlainObject,
  makeError,
  roundTo
} from './shared.mjs';

const SEMVER = /^\d+\.\d+\.\d+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const METRIC_KEYS = Object.freeze([
  'lighthousePerformanceScore',
  'lcpMs',
  'cls',
  'fcpMs',
  'totalBlockingTimeMs',
  'speedIndexMs',
  'totalByteWeight'
]);
const REQUIRED_CATALOG_DIGEST_KEYS = Object.freeze([
  'ws17RegistryDigest',
  'ws17CatalogDigest',
  'ws20CatalogDigest',
  'ws20ConfigDigest',
  'ws20RegistryDigest',
  'ws20PreviewDigest'
]);

function sha256Text(value) {
  return ws2.sha256Hex(String(value));
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

export function buildWs22LandingPages(preview) {
  if (!isPlainObject(preview) || !Array.isArray(preview.files) || !isPlainObject(preview.config)) {
    throw new TypeError('buildWs22LandingPages requires a composed WS20 preview bundle');
  }
  const sitesById = new Map((preview.config.sites ?? []).map(site => [site.id, site]));
  const filesByPath = new Map(preview.files.map(file => [file.localPath, file]));
  return freezeDeep(WS22_REPRESENTATIVE_LANDING_PAGES.map(definition => {
    const site = sitesById.get(definition.siteId);
    if (!site) throw new Error('Missing representative landing site in preview: ' + definition.siteId);
    const page = (site.pages ?? []).find(entry => entry.pageId === definition.pageId);
    if (!page) throw new Error('Missing representative landing page in preview: ' + definition.id);
    const localPath = site.previewRoot + page.localPath;
    const file = filesByPath.get(localPath);
    if (!file) throw new Error('Missing representative landing file in preview: ' + localPath);
    return {
      ...definition,
      layout: site.layout,
      localPath,
      pageSha256: sha256Text(file.content)
    };
  }));
}

export function summarizePerformanceRuns(runs) {
  if (!Array.isArray(runs) || runs.length === 0) {
    throw new TypeError('summarizePerformanceRuns requires at least one measured run');
  }
  const pick = key => runs.map(run => {
    if (!isPlainObject(run) || !isFiniteNumber(run[key])) {
      throw new TypeError('Performance run requires numeric ' + key);
    }
    return run[key];
  });
  return freezeDeep({
    lighthousePerformanceScore: Math.round(median(pick('lighthousePerformanceScore'))),
    lcpMs: roundTo(median(pick('lcpMs')), 2),
    cls: roundTo(median(pick('cls')), 4),
    fcpMs: roundTo(median(pick('fcpMs')), 2),
    totalBlockingTimeMs: roundTo(median(pick('totalBlockingTimeMs')), 2),
    speedIndexMs: roundTo(median(pick('speedIndexMs')), 2),
    totalByteWeight: Math.round(median(pick('totalByteWeight')))
  });
}

export function computePerformanceChecks(metrics) {
  if (!isPlainObject(metrics) ||
    !isFiniteNumber(metrics.lighthousePerformanceScore) ||
    !isFiniteNumber(metrics.lcpMs) ||
    !isFiniteNumber(metrics.cls)) {
    throw new TypeError('computePerformanceChecks requires numeric Lighthouse performance, LCP and CLS metrics');
  }
  return freezeDeep({
    lighthousePerformance: metrics.lighthousePerformanceScore >= WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin,
    lcp: metrics.lcpMs <= WS22_PERFORMANCE_TARGETS.lcpMsMax,
    cls: metrics.cls <= WS22_PERFORMANCE_TARGETS.clsMax
  });
}

export function computePerformanceExceptions(metrics, checks) {
  const exceptions = [];
  if (!checks.lighthousePerformance) {
    exceptions.push({
      metric: 'lighthousePerformanceScore',
      measured: metrics.lighthousePerformanceScore,
      threshold: WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin,
      operator: '>=',
      reason: 'measured_below_target'
    });
  }
  if (!checks.lcp) {
    exceptions.push({
      metric: 'lcpMs',
      measured: metrics.lcpMs,
      threshold: WS22_PERFORMANCE_TARGETS.lcpMsMax,
      operator: '<=',
      reason: 'measured_above_target'
    });
  }
  if (!checks.cls) {
    exceptions.push({
      metric: 'cls',
      measured: metrics.cls,
      threshold: WS22_PERFORMANCE_TARGETS.clsMax,
      operator: '<=',
      reason: 'measured_above_target'
    });
  }
  return freezeDeep(exceptions);
}

export function buildWs22PerformanceSummary(pages) {
  const list = Array.isArray(pages) ? pages : [];
  const passCount = list.filter(page => page?.status === 'pass').length;
  const exceptionCount = list.filter(page => page?.status === 'exception').length;
  const unmeasuredCount = list.filter(page => page?.status === 'unmeasured').length;
  const targetMet = list.length > 0 && passCount === list.length && exceptionCount === 0 && unmeasuredCount === 0;
  return freezeDeep({
    pageCount: list.length,
    passCount,
    exceptionCount,
    unmeasuredCount,
    targetMet,
    status: targetMet ? 'target-met' : 'exceptions-recorded'
  });
}

export function computeWs22PerformanceDigest(report) {
  return digestText(canonicalJson({
    schema: report?.schema ?? null,
    version: report?.version ?? null,
    notice: report?.notice ?? null,
    catalogRevision: report?.catalogRevision ?? null,
    matrixDigest: report?.matrixDigest ?? null,
    targets: report?.targets ?? null,
    conditions: report?.conditions ?? null,
    pages: report?.pages ?? null,
    exceptions: report?.exceptions ?? null,
    summary: report?.summary ?? null
  }));
}

function validateCatalogRevision(revision, errors, path) {
  if (!isPlainObject(revision)) {
    errors.push(makeError({ code: 'missing_catalog_revision', path, message: 'Performance evidence must pin the measured catalog revision' }));
    return;
  }
  for (const key of REQUIRED_CATALOG_DIGEST_KEYS) {
    if (!isHex64(revision[key])) {
      errors.push(makeError({ code: 'invalid_catalog_digest', path: path + '.' + key, message: key + ' must be a 64-character digest' }));
    }
  }
  if (!boundedString(revision.ws17RegistryId, 120)) {
    errors.push(makeError({ code: 'invalid_catalog_revision', path: path + '.ws17RegistryId', message: 'Catalog revision requires the WS17 registry id' }));
  }
  if (!boundedString(revision.ws17RegistrySchema, 120)) {
    errors.push(makeError({ code: 'invalid_catalog_revision', path: path + '.ws17RegistrySchema', message: 'Catalog revision requires the WS17 registry schema' }));
  }
  if (revision.ws17RegistryVersion !== 1 || revision.variantCount !== 35 || revision.familyCount !== 18) {
    errors.push(makeError({ code: 'catalog_revision_count_mismatch', path, message: 'Catalog revision must record version 1, 35 variants and 18 families' }));
  }
  const expectedSites = WS22_REPRESENTATIVE_LANDING_PAGES.map(page => page.siteId);
  if (canonicalJson(revision.bundledSiteIds) !== canonicalJson(expectedSites)) {
    errors.push(makeError({ code: 'catalog_revision_sites_mismatch', path: path + '.bundledSiteIds', message: 'Catalog revision must pin the six bundled examples in order' }));
  }
  if (!Array.isArray(revision.deviceWidths) || revision.deviceWidths.length !== 3 ||
    canonicalJson(revision.deviceWidths.map(entry => entry?.width)) !== canonicalJson([375, 768, 1440])) {
    errors.push(makeError({ code: 'catalog_revision_device_widths', path: path + '.deviceWidths', message: 'Catalog revision must preserve the 375/768/1440 device widths' }));
  }
  if (!isPlainObject(revision.breakpoints)) {
    errors.push(makeError({ code: 'catalog_revision_breakpoints', path: path + '.breakpoints', message: 'Catalog revision requires responsive breakpoints' }));
  }
}

function matchesExpectedRevision(revision, expected) {
  if (!isPlainObject(expected)) return true;
  return Object.keys(expected).every(key => canonicalJson(revision?.[key]) === canonicalJson(expected[key]));
}

function validateConditions(conditions, errors) {
  if (!isPlainObject(conditions)) {
    errors.push(makeError({ code: 'missing_performance_conditions', path: 'conditions', message: 'Performance evidence requires recorded test conditions' }));
    return;
  }
  const policy = WS22_PERFORMANCE_CONDITIONS_POLICY;
  if (conditions.tool !== 'lighthouse') {
    errors.push(makeError({ code: 'invalid_performance_tool', path: 'conditions.tool', message: 'Performance evidence must be measured with Lighthouse' }));
  }
  if (typeof conditions.toolAvailable !== 'boolean') {
    errors.push(makeError({ code: 'invalid_tool_availability', path: 'conditions.toolAvailable', message: 'Conditions must record whether the measurement tool was available' }));
  }
  if (!boundedString(conditions.lighthouseVersion, 40) || !SEMVER.test(conditions.lighthouseVersion ?? '')) {
    errors.push(makeError({ code: 'invalid_lighthouse_version', path: 'conditions.lighthouseVersion', message: 'Recorded Lighthouse version must be a semver string' }));
  }
  if (conditions.formFactor !== policy.formFactor) {
    errors.push(makeError({ code: 'invalid_form_factor', path: 'conditions.formFactor', message: 'Performance measurement must use the mobile form factor' }));
  }
  const emulation = conditions.screenEmulation;
  if (!isPlainObject(emulation) ||
    emulation.mobile !== true ||
    emulation.width !== policy.screenEmulation.width ||
    emulation.height !== policy.screenEmulation.height ||
    emulation.deviceScaleFactor !== policy.screenEmulation.deviceScaleFactor) {
    errors.push(makeError({
      code: 'invalid_screen_emulation',
      path: 'conditions.screenEmulation',
      message: 'Screen emulation must match the recorded mobile 412x823 @1.75 profile'
    }));
  }
  if (conditions.throttlingMethod !== policy.throttlingMethod) {
    errors.push(makeError({ code: 'invalid_throttling_method', path: 'conditions.throttlingMethod', message: 'Throttling method must stay simulated' }));
  }
  const throttling = conditions.throttling;
  if (!isPlainObject(throttling) ||
    !isFiniteNumber(throttling.rttMs) || throttling.rttMs < policy.throttling.rttMs ||
    !isFiniteNumber(throttling.throughputKbps) || throttling.throughputKbps > policy.throttling.throughputKbps ||
    !isFiniteNumber(throttling.cpuSlowdownMultiplier) || throttling.cpuSlowdownMultiplier < policy.throttling.cpuSlowdownMultiplier) {
    errors.push(makeError({
      code: 'invalid_throttling_profile',
      path: 'conditions.throttling',
      message: 'Simulated throttling must be at least as strict as the recorded 150 ms RTT / 1638.4 Kbps / 4x CPU profile'
    }));
  }
  if (!Number.isInteger(conditions.runsPerPage) || conditions.runsPerPage < 1 || conditions.runsPerPage > WS22_LIMITS.maxRunsPerPage) {
    errors.push(makeError({ code: 'invalid_runs_per_page', path: 'conditions.runsPerPage', message: 'runsPerPage must be an integer between 1 and ' + WS22_LIMITS.maxRunsPerPage }));
  }
  const server = conditions.server;
  if (!isPlainObject(server) ||
    server.host !== '127.0.0.1' ||
    server.protocol !== 'http' ||
    server.cacheControl !== 'no-store' ||
    server.staticPreview !== true ||
    server.loopbackOnly !== true) {
    errors.push(makeError({ code: 'invalid_test_server', path: 'conditions.server', message: 'Measurement must serve the static preview loopback-only from 127.0.0.1 over http with no-store' }));
  }
  if (!boundedString(conditions.recordedAt, 40) || !ISO_DATE.test(conditions.recordedAt ?? '') || Number.isNaN(Date.parse(conditions.recordedAt))) {
    errors.push(makeError({ code: 'invalid_recorded_at', path: 'conditions.recordedAt', message: 'Conditions require an ISO-8601 recordedAt timestamp' }));
  }
  for (const key of ['command', 'nodeVersion', 'platform', 'cpuModel', 'browserUserAgent', 'networkUserAgent', 'pageSource']) {
    if (!boundedString(conditions[key], 600)) {
      errors.push(makeError({ code: 'missing_condition_field', path: 'conditions.' + key, message: 'Recorded test conditions require bounded ' + key }));
    }
  }
}

function validateRun(run, index, conditions, errors, path) {
  if (!isPlainObject(run)) {
    errors.push(makeError({ code: 'invalid_performance_run', path, message: 'Performance run must be an object' }));
    return;
  }
  if (!boundedString(run.fetchTime, 40) || !ISO_DATE.test(run.fetchTime ?? '') || Number.isNaN(Date.parse(run.fetchTime))) {
    errors.push(makeError({ code: 'invalid_run_timestamp', path: path + '.fetchTime', message: 'Measured run requires an ISO-8601 fetchTime' }));
  }
  if (run.lighthouseVersion !== conditions.lighthouseVersion) {
    errors.push(makeError({ code: 'run_lighthouse_version_mismatch', path: path + '.lighthouseVersion', message: 'Each measured run must match the recorded Lighthouse version' }));
  }
  for (const key of METRIC_KEYS) {
    if (!isFiniteNumber(run[key])) {
      errors.push(makeError({ code: 'missing_run_metric', path: path + '.' + key, message: 'Measured run requires numeric ' + key }));
    } else if (key !== 'totalByteWeight' && run[key] < 0) {
      errors.push(makeError({ code: 'invalid_run_metric', path: path + '.' + key, message: 'Measured run metric must be non-negative' }));
    } else if (key === 'totalByteWeight' && run[key] < 0) {
      errors.push(makeError({ code: 'invalid_run_metric', path: path + '.' + key, message: 'Measured run byte weight must be non-negative' }));
    }
  }
  if (run.lighthousePerformanceScore < 0 || run.lighthousePerformanceScore > 100) {
    errors.push(makeError({ code: 'invalid_lighthouse_score', path: path + '.lighthousePerformanceScore', message: 'Lighthouse performance score must be between 0 and 100' }));
  }
  if (!isFiniteNumber(run.benchmarkIndex) || run.benchmarkIndex <= 0) {
    errors.push(makeError({ code: 'missing_benchmark_index', path: path + '.benchmarkIndex', message: 'Measured run requires positive benchmarkIndex' }));
  }
}

function validatePage(page, index, expectedLanding, conditions, errors) {
  const path = 'pages[' + index + ']';
  if (!isPlainObject(page)) {
    errors.push(makeError({ code: 'invalid_performance_page', path, message: 'Performance page entry must be an object' }));
    return null;
  }
  const expected = WS22_REPRESENTATIVE_LANDING_PAGES[index];
  if (page.id !== expected.id || page.siteId !== expected.siteId || page.pageId !== expected.pageId || page.urlPath !== expected.urlPath) {
    errors.push(makeError({ code: 'landing_page_identity_mismatch', path, message: 'Performance pages must cover the six representative landing pages in contract order' }));
  }
  if (!isHex64(page.pageSha256)) {
    errors.push(makeError({ code: 'invalid_page_sha256', path: path + '.pageSha256', message: 'Performance page requires a 64-character served page digest' }));
  }
  if (expectedLanding) {
    if (expectedLanding.localPath !== page.localPath || expectedLanding.pageSha256 !== page.pageSha256) {
      errors.push(makeError({ code: 'stale_landing_page', path, message: 'Performance measurement does not match the current served page output for ' + expected.id }));
    }
  } else if (!boundedString(page.localPath, 240)) {
    errors.push(makeError({ code: 'invalid_page_path', path: path + '.localPath', message: 'Performance page requires a bounded preview localPath' }));
  }
  if (!['pass', 'exception', 'unmeasured'].includes(page.status)) {
    errors.push(makeError({ code: 'invalid_page_status', path: path + '.status', message: 'Performance page status must be pass, exception or unmeasured' }));
  }
  if (typeof page.measured !== 'boolean') {
    errors.push(makeError({ code: 'invalid_measured_flag', path: path + '.measured', message: 'Performance page requires a measured boolean' }));
    return null;
  }
  const exceptions = Array.isArray(page.exceptions) ? page.exceptions : null;
  if (exceptions === null) {
    errors.push(makeError({ code: 'missing_page_exceptions', path: path + '.exceptions', message: 'Performance page requires an exceptions array' }));
    return null;
  }
  if (!page.measured) {
    if (!Array.isArray(page.runs) || page.runs.length !== 0) {
      errors.push(makeError({ code: 'unmeasured_runs_present', path: path + '.runs', message: 'Unmeasured pages must not contain measured runs' }));
    }
    if (page.metrics !== null || page.checks !== null) {
      errors.push(makeError({ code: 'unmeasured_metrics_claimed', path, message: 'Unmeasured pages must not claim metrics or checks' }));
    }
    if (page.status !== 'unmeasured') {
      errors.push(makeError({ code: 'unmeasured_status_mismatch', path: path + '.status', message: 'Unmeasured pages must use status unmeasured and can never pass' }));
    }
    if (!boundedString(page.unmeasuredReason, WS22_LIMITS.maxMessageChars)) {
      errors.push(makeError({ code: 'missing_unmeasured_reason', path: path + '.unmeasuredReason', message: 'Unmeasured pages require a recorded reason' }));
    }
    if (exceptions.length !== 1 ||
      exceptions[0]?.metric !== 'measurement' ||
      exceptions[0]?.measured !== null ||
      exceptions[0]?.threshold !== 'lighthouse-mobile' ||
      exceptions[0]?.operator !== null ||
      !boundedString(exceptions[0]?.reason, WS22_LIMITS.maxMessageChars) ||
      exceptions[0]?.reason !== page.unmeasuredReason) {
      errors.push(makeError({ code: 'unmeasured_exception_mismatch', path: path + '.exceptions', message: 'Unmeasured page must record one matching measurement exception and no metric claims' }));
    }
    return [{
      pageId: page.id,
      metric: 'measurement',
      measured: null,
      threshold: 'lighthouse-mobile',
      operator: null,
      reason: typeof page.unmeasuredReason === 'string' ? page.unmeasuredReason : 'unmeasured'
    }];
  }
  if (page.unmeasuredReason !== null && page.unmeasuredReason !== undefined) {
    errors.push(makeError({ code: 'measured_reason_mismatch', path: path + '.unmeasuredReason', message: 'Measured pages must record unmeasuredReason as null' }));
  }
  if (page.status === 'unmeasured') {
    errors.push(makeError({ code: 'measured_status_mismatch', path: path + '.status', message: 'Measured pages cannot use status unmeasured' }));
  }
  if (!Array.isArray(page.runs) || page.runs.length !== conditions.runsPerPage) {
    errors.push(makeError({ code: 'run_count_mismatch', path: path + '.runs', message: 'Measured pages require exactly runsPerPage measured runs' }));
    return null;
  }
  let runsValid = true;
  for (let runIndex = 0; runIndex < page.runs.length; runIndex += 1) {
    validateRun(page.runs[runIndex], runIndex, conditions, errors, path + '.runs[' + runIndex + ']');
    const run = page.runs[runIndex];
    if (!isPlainObject(run) || !METRIC_KEYS.every(key => isFiniteNumber(run[key]))) runsValid = false;
  }
  if (!runsValid) return null;
  const expectedMetrics = summarizePerformanceRuns(page.runs);
  if (!isPlainObject(page.metrics) || canonicalJson(page.metrics) !== canonicalJson(expectedMetrics)) {
    errors.push(makeError({ code: 'performance_metrics_mismatch', path: path + '.metrics', message: 'Page metrics must equal the median of its recorded runs' }));
    return null;
  }
  const expectedChecks = computePerformanceChecks(expectedMetrics);
  if (!isPlainObject(page.checks) || canonicalJson(page.checks) !== canonicalJson(expectedChecks)) {
    errors.push(makeError({ code: 'performance_checks_mismatch', path: path + '.checks', message: 'Performance checks must be recomputed from measured metrics and fixed targets' }));
  }
  const expectedStatus = expectedChecks.lighthousePerformance && expectedChecks.lcp && expectedChecks.cls ? 'pass' : 'exception';
  if (page.status !== expectedStatus) {
    if (page.status === 'pass') {
      errors.push(makeError({ code: 'forged_performance_pass', path: path + '.status', message: 'Page cannot pass while a measured metric misses its target' }));
    } else {
      errors.push(makeError({ code: 'performance_status_mismatch', path: path + '.status', message: 'Page status must be recomputed from measured metrics and targets' }));
    }
  }
  const expectedExceptions = computePerformanceExceptions(expectedMetrics, expectedChecks);
  if (canonicalJson(exceptions) !== canonicalJson(expectedExceptions)) {
    errors.push(makeError({ code: 'performance_exceptions_mismatch', path: path + '.exceptions', message: 'Page exceptions must list every missed target and nothing else' }));
  }
  return expectedExceptions.map(entry => ({ pageId: page.id, ...entry }));
}

export function validateWs22PerformanceReport(report, options) {
  const opts = checkOptions(options, 'validateWs22PerformanceReport', [
    'expectedCatalogRevision', 'expectedMatrixDigest', 'expectedLandingPages'
  ]);
  const errors = [];
  if (!isPlainObject(report)) {
    return finalizeValidation([makeError({ code: 'invalid_performance_report', path: 'report', message: 'Performance report must be an object' })]);
  }
  if (report.schema !== WS22_PERFORMANCE_SCHEMA) {
    errors.push(makeError({ code: 'invalid_performance_schema', path: 'schema', message: 'Invalid WS22 performance report schema' }));
  }
  if (report.version !== WS22_PERFORMANCE_VERSION) {
    errors.push(makeError({ code: 'invalid_performance_version', path: 'version', message: 'Unsupported WS22 performance report version' }));
  }
  if (!boundedString(report.notice, 600)) {
    errors.push(makeError({ code: 'missing_notice', path: 'notice', message: 'Performance report must carry the WS22 notice' }));
  }
  validateCatalogRevision(report.catalogRevision, errors, 'catalogRevision');
  if (opts.expectedCatalogRevision !== undefined && !matchesExpectedRevision(report.catalogRevision, opts.expectedCatalogRevision)) {
    errors.push(makeError({ code: 'stale_catalog_revision', path: 'catalogRevision', message: 'Performance report catalog revision does not match the live measured revision' }));
  }
  if (!/^[a-f0-9]{16}$/.test(report.matrixDigest ?? '')) {
    errors.push(makeError({ code: 'invalid_matrix_digest', path: 'matrixDigest', message: 'Performance report requires the measured WS21 matrix digest' }));
  }
  if (opts.expectedMatrixDigest !== undefined && report.matrixDigest !== opts.expectedMatrixDigest) {
    errors.push(makeError({ code: 'stale_matrix_digest', path: 'matrixDigest', message: 'Performance report matrix digest is stale' }));
  }
  if (!isPlainObject(report.targets) ||
    report.targets.tool !== WS22_PERFORMANCE_TARGETS.tool ||
    report.targets.lighthousePerformanceMin !== WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin ||
    report.targets.lcpMsMax !== WS22_PERFORMANCE_TARGETS.lcpMsMax ||
    report.targets.clsMax !== WS22_PERFORMANCE_TARGETS.clsMax ||
    report.targets.formFactor !== WS22_PERFORMANCE_TARGETS.formFactor ||
    canonicalJson(report.targets.representativePageIds) !== canonicalJson(WS22_PERFORMANCE_TARGETS.representativePageIds)) {
    errors.push(makeError({ code: 'performance_targets_mismatch', path: 'targets', message: 'Performance report targets must match the fixed WS22 thresholds and representative pages' }));
  }
  validateConditions(report.conditions, errors);
  const expectedLandingList = Array.isArray(opts.expectedLandingPages) ? opts.expectedLandingPages : null;
  if (expectedLandingList !== null && expectedLandingList.length !== WS22_REPRESENTATIVE_LANDING_PAGES.length) {
    errors.push(makeError({ code: 'invalid_expected_landing_pages', path: 'options.expectedLandingPages', message: 'Expected landing pages must cover the six representative landing pages' }));
  }
  const allExceptions = [];
  let pagesMeasured = 0;
  let computedSummary = null;
  if (!Array.isArray(report.pages)) {
    errors.push(makeError({ code: 'missing_performance_pages', path: 'pages', message: 'Performance report requires a pages array' }));
  } else {
    if (report.pages.length !== WS22_REPRESENTATIVE_LANDING_PAGES.length) {
      errors.push(makeError({ code: 'performance_page_count_mismatch', path: 'pages', message: 'Performance report must cover all six representative landing pages exactly once' }));
    }
    const ids = report.pages.map(page => page?.id);
    if (new Set(ids).size !== ids.length) {
      errors.push(makeError({ code: 'duplicate_performance_page', path: 'pages', message: 'Performance report contains duplicate landing pages' }));
    }
    for (let index = 0; index < report.pages.length; index += 1) {
      const expectedLanding = expectedLandingList?.[index] ?? null;
      const page = report.pages[index];
      if (page?.measured === true) pagesMeasured += 1;
      const exceptions = validatePage(page, index, expectedLanding, report.conditions ?? {}, errors);
      if (exceptions) allExceptions.push(...exceptions);
    }
    computedSummary = buildWs22PerformanceSummary(report.pages);
    if (!isPlainObject(report.summary) || canonicalJson(report.summary) !== canonicalJson(computedSummary)) {
      errors.push(makeError({ code: 'performance_summary_mismatch', path: 'summary', message: 'Performance summary must be recomputed from page statuses and targets' }));
    }
    const expectedGlobalExceptions = Array.isArray(report.pages)
      ? report.pages.flatMap(page => (Array.isArray(page?.exceptions) ? page.exceptions : []).map(entry => ({
        pageId: page?.id,
        ...entry
      })))
      : [];
    if (canonicalJson(report.exceptions ?? null) !== canonicalJson(expectedGlobalExceptions)) {
      errors.push(makeError({ code: 'performance_exceptions_mismatch', path: 'exceptions', message: 'Report exceptions must flatten the per-page exceptions exactly' }));
    }
    if (report.ok !== computedSummary.targetMet) {
      errors.push(makeError({ code: 'report_ok_mismatch', path: 'ok', message: 'Performance report ok flag must equal the recomputed target state' }));
    }
    if (isPlainObject(report.conditions) && report.conditions.toolAvailable === false && pagesMeasured > 0) {
      errors.push(makeError({ code: 'measured_without_tool', path: 'conditions.toolAvailable', message: 'Measured pages cannot be claimed while the tool is recorded as unavailable' }));
    }
    if (isPlainObject(report.conditions) && report.conditions.toolAvailable !== true && pagesMeasured > 0) {
      errors.push(makeError({ code: 'measured_without_tool', path: 'conditions.toolAvailable', message: 'Measured pages require toolAvailable true' }));
    }
  }
  const expectedDigest = computeWs22PerformanceDigest(report);
  if (!isHex64(report.performanceDigest)) {
    errors.push(makeError({ code: 'missing_performance_digest', path: 'performanceDigest', message: 'Performance report requires a 64-character performanceDigest' }));
  } else if (report.performanceDigest !== expectedDigest) {
    errors.push(makeError({ code: 'performance_digest_mismatch', path: 'performanceDigest', message: 'Performance report digest does not match its measured content' }));
  }
  if (JSON.stringify(report).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'report', message: 'Performance report must not contain scopeKey' }));
  }
  return finalizeValidation(errors, {
    ok: errors.length === 0,
    targetMet: errors.length === 0 && computedSummary?.targetMet === true,
    performanceDigest: typeof report.performanceDigest === 'string' ? report.performanceDigest : null,
    summary: computedSummary,
    exceptions: allExceptions
  });
}

export function formatWs22PerformanceSummary(reportOrValidation) {
  const summary = reportOrValidation?.summary ?? null;
  const lines = [];
  lines.push('WS22 mobile performance evidence ' +
    (summary?.targetMet ? 'TARGET MET' : 'EXCEPTIONS RECORDED'));
  if (summary) {
    lines.push('pages: ' + summary.pageCount + ' · pass: ' + summary.passCount +
      ' · exceptions: ' + summary.exceptionCount + ' · unmeasured: ' + summary.unmeasuredCount);
  }
  lines.push('targets: Lighthouse mobile >= ' + WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin +
    ' · LCP <= ' + WS22_PERFORMANCE_TARGETS.lcpMsMax + ' ms · CLS <= ' + WS22_PERFORMANCE_TARGETS.clsMax);
  const pages = reportOrValidation?.pages;
  if (Array.isArray(pages)) {
    for (const page of pages) {
      if (page.measured && page.metrics) {
        lines.push('- ' + page.id + ': score ' + page.metrics.lighthousePerformanceScore +
          ' · LCP ' + page.metrics.lcpMs + ' ms · CLS ' + page.metrics.cls + ' · ' + page.status);
      } else {
        lines.push('- ' + page.id + ': unmeasured (' + page.unmeasuredReason + ')');
      }
    }
  }
  lines.push(WS22_NOTICE);
  return lines.join('\n');
}
