// WS22 independent integration review tests (M4 hub #313, work thread #383).
// Exercises the live WS17-WS21 sources, snapshots and committed evidence and
// verifies tampered/stale inputs are refused.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws22 from '../../src/ws22-independent/index.mjs';
import { ws20 } from '../../src/ws22-independent/repository.mjs';
import { collectWs22Snapshot, readWs22Evidence } from '../../src/ws22-independent/cli.mjs';
import * as ws21 from '../../src/ws21-run/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const readJson = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const snapshot = collectWs22Snapshot();
const evidence = readWs22Evidence();
const performanceReport = evidence.performanceReport ?? readJson('packages/site-spec/test/ws22-independent/evidence/performance-report.json');
const preview = ws20.composeWs20Preview();
const liveRegistry = ws20.buildWs20Registry({ catalog: preview.catalog });
const matrix = ws21.buildWs21Matrix();
const review = ws22.buildWs22Review({ snapshot, performanceReport });

test('live independent review passes all nine areas with exact catalog revision and reviewer identity', () => {
  assert.equal(review.schema, ws22.WS22_REVIEW_SCHEMA);
  assert.equal(review.version, ws22.WS22_REVIEW_VERSION);
  assert.equal(review.ok, true, JSON.stringify(review.summary));
  assert.equal(review.summary.areaCount, 9);
  assert.equal(review.summary.passedAreas, 9);
  assert.equal(review.summary.failedAreas, 0);
  assert.equal(review.summary.failedChecks, 0);
  assert.deepEqual(review.summary.failedCheckIds, []);
  assert.equal(review.reviewer.independent, true);
  assert.notEqual(review.reviewer.identity, 'implementer');
  assert.notEqual(review.reviewer.role, 'implementer');
  assert.equal(review.reviewer.capabilities.length, 8);
  assert.match(review.notice, /not owner release approval/i);
  assert.match(review.reviewDigest, /^[a-f0-9]{64}$/);
  assert.equal(review.catalogRevision.ws20PreviewDigest, preview.previewDigest);
  assert.equal(review.catalogRevision.ws20CatalogDigest, preview.catalog.catalogDigest);
  assert.equal(review.catalogRevision.ws20ConfigDigest, preview.config.configDigest);
  assert.equal(review.catalogRevision.ws20RegistryDigest, preview.files.find(file => file.localPath === 'registry.json').sha256);
  assert.deepEqual(review.catalogRevision, matrix.catalogRevision);
  assert.equal(review.matrixDigest, matrix.matrixDigest);
  assert.equal(review.ws21Gate.ok, true);
  assert.equal(review.ws21Gate.acceptedStatus, 'accepted');
  assert.deepEqual(review.ws21Gate.acceptedCatalogRevision, matrix.catalogRevision);
  assert.equal(review.performance.validationOk, true);
  assert.equal(review.performance.targetMet, true);
  assert.equal(review.performance.ok, true);
  for (const areaId of ws22.WS22_REVIEW_AREA_IDS) {
    const area = review.areas[areaId];
    assert.ok(area, 'area exists: ' + areaId);
    assert.equal(area.ok, true, areaId + ' findings: ' + JSON.stringify(area.checks.flatMap(check => check.findings)));
    assert.equal(area.id, areaId);
    assert.ok(area.checkCount >= 2, areaId + ' has checks');
    assert.equal(area.passed + area.failed, area.checkCount);
  }
});

test('review is deterministic, validates, and rendered summary states boundaries', () => {
  const again = ws22.buildWs22Review({ snapshot, performanceReport });
  assert.equal(again.reviewDigest, review.reviewDigest);
  const validation = ws22.validateWs22ReviewReport(review, {
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest,
    performanceReport
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.reviewDigest, review.reviewDigest);
  const summary = ws22.formatWs22ReviewSummary(review);
  assert.match(summary, /WS22 independent integration review PASS/);
  assert.match(summary, /9|checks/);
  assert.match(summary, /WS21 gate: accepted/);
  assert.match(summary, /performance: target-met/);
  assert.match(summary, /not owner release approval/i);
});

test('area evaluators detect tampered registry, purity, theme, repeatability and determinism', () => {
  // Registry: stale committed registry fixture and wrong variant count.
  const staleRegistrySnapshot = {
    ...snapshot,
    ws22: {
      ...snapshot.ws22,
      ws20Snapshots: {
        ...snapshot.ws22.ws20Snapshots,
        registry: { ...snapshot.ws22.ws20Snapshots.registry, registryDigest: '0'.repeat(64) }
      }
    }
  };
  const staleRegistry = ws22.evaluateRegistryArea(staleRegistrySnapshot, preview);
  assert.equal(staleRegistry.ok, false);
  assert.ok(staleRegistry.checks.some(check => check.findings.some(finding => finding.code === 'registry_fixture_stale')));

  const wrongCountPreview = { ...preview, catalog: { ...preview.catalog, variantCount: 34 } };
  const registryCount = ws22.evaluateRegistryArea(snapshot, wrongCountPreview);
  assert.equal(registryCount.ok, false);
  assert.ok(registryCount.checks.some(check => check.findings.some(finding => finding.code === 'catalog_counts_mismatch')));

  // Dependency/purity: a Node built-in import in a claimed core module is refused.
  const impurePath = 'packages/site-spec/src/ws22-independent/contract.mjs';
  const impureSnapshot = {
    ...snapshot,
    sourceFiles: {
      ...snapshot.sourceFiles,
      [impurePath]: "import { readFileSync } from 'node:fs';\n" + snapshot.sourceFiles[impurePath]
    }
  };
  const impure = ws22.evaluateDependencyArea(impureSnapshot, preview, liveRegistry);
  assert.equal(impure.ok, false);
  assert.ok(impure.checks.some(check => check.findings.some(finding => finding.code === 'core_node_builtin' && finding.path === impurePath)));

  // Dependency manifest: adding a runtime dependency is refused.
  const depSnapshot = {
    ...snapshot,
    packageJson: {
      ...snapshot.packageJson,
      dependencies: { leftpad: '1.0.0' }
    }
  };
  const dependency = ws22.evaluateDependencyArea(depSnapshot, preview, liveRegistry);
  assert.equal(dependency.ok, false);
  assert.ok(dependency.checks.some(check => check.findings.some(finding => finding.code === 'unexpected_root_dependency_field')));

  // Theme isolation: global selectors and unscoped tokens are refused.
  const tamperedFiles = preview.files.map(file => {
    if (file.kind !== 'page' || file.siteId !== 'industry-nonprofit' || file.localPath !== 'sites/industry-nonprofit/index.html') return file;
    return {
      ...file,
      content: file.content
        .replace('<style>', '<style>\n:root { --lo-bg: #fff; }\nbody { color: red; }')
        .replace(/<\/style>/, '\n[data-lo-scope="lo-ffffffffffff"] { --lo-bg: #000; }\n</style>')
    };
  });
  const theme = ws22.evaluateThemeIsolationArea({ ...preview, files: tamperedFiles });
  assert.equal(theme.ok, false);
  const themeCodes = theme.checks.flatMap(check => check.findings.map(finding => finding.code));
  assert.ok(themeCodes.includes('global_selector_present'));
  assert.ok(themeCodes.includes('unscoped_css_selector'));

  // Repeatability: a mutated preview digest fails independent recomposition.
  const repeatability = ws22.evaluateRepeatabilityArea(snapshot, { ...preview, previewDigest: '0'.repeat(64) });
  assert.equal(repeatability.ok, false);
  assert.ok(repeatability.checks.some(check => check.findings.some(finding => finding.code === 'preview_digest_changed')));

  // Deterministic output: tampered file content, digest and byte count fail.
  const tamperedOutputFiles = preview.files.map((file, index) => index === 0 ? { ...file, content: file.content + ' ' } : file);
  const deterministic = ws22.evaluateDeterministicOutputArea(snapshot, { ...preview, files: tamperedOutputFiles }, liveRegistry);
  assert.equal(deterministic.ok, false);
  const deterministicCodes = deterministic.checks.flatMap(check => check.findings.map(finding => finding.code));
  assert.ok(deterministicCodes.includes('file_digest_mismatch'));
  assert.ok(deterministicCodes.includes('file_bytes_mismatch'));

  // Fixture coverage: removing an example breaks page/site coverage.
  const coverage = ws22.evaluateFixtureCoverageArea({
    ...preview,
    config: { ...preview.config, sites: preview.config.sites.filter(site => site.id !== 'industry-nonprofit') },
    summary: { ...preview.summary, siteCount: 5, pageCount: 22, routeCount: 22, siteIds: preview.summary.siteIds.filter(id => id !== 'industry-nonprofit') }
  });
  assert.equal(coverage.ok, false);
  assert.ok(coverage.checks.some(check => check.findings.some(finding => finding.code === 'industry_preview_missing')));
});

test('license/provenance area refuses an unreviewed dependency and keeps owned CSS-only assets', () => {
  const base = ws22.evaluateLicenseProvenanceArea(snapshot, preview);
  assert.equal(base.ok, true, JSON.stringify(base.checks.flatMap(check => check.findings)));
  const tamperedSnapshot = {
    ...snapshot,
    packageJson: {
      ...snapshot.packageJson,
      devDependencies: { ...snapshot.packageJson.devDependencies, 'bad-package': '1.0.0' }
    }
  };
  const tampered = ws22.evaluateLicenseProvenanceArea(tamperedSnapshot, preview);
  assert.equal(tampered.ok, false);
  assert.ok(tampered.checks.some(check => check.id === 'ws10-license-review' && !check.ok));
});

test('WS21 gate blocks stale or tampered browser/visual evidence at the live revision', () => {
  const staleCatalog = {
    ...snapshot,
    ws22: {
      ...snapshot.ws22,
      ws21Evidence: {
        browserReport: {
          ...snapshot.ws22.ws21Evidence.browserReport,
          catalogRevision: { ...snapshot.ws22.ws21Evidence.browserReport.catalogRevision, ws20PreviewDigest: '0'.repeat(64) }
        },
        visualReview: snapshot.ws22.ws21Evidence.visualReview
      }
    }
  };
  const stale = ws22.evaluateWs21Gate(staleCatalog, matrix);
  assert.equal(stale.gate.ok, false);
  assert.equal(stale.gate.acceptedStatus, 'blocked');
  assert.equal(stale.gate.acceptedCatalogRevision, null);
  assert.ok(stale.gate.blockers.some(blocker => blocker.code === 'ws21_browser_report_invalid'));

  const tamperedAudit = {
    ...snapshot,
    ws22: {
      ...snapshot.ws22,
      ws21Evidence: {
        browserReport: (() => {
          const report = clone(snapshot.ws22.ws21Evidence.browserReport);
          report.audits[0].checks.statusOk = false;
          return report;
        })(),
        visualReview: snapshot.ws22.ws21Evidence.visualReview
      }
    }
  };
  const auditGate = ws22.evaluateWs21Gate(tamperedAudit, matrix);
  assert.equal(auditGate.gate.ok, false);
  assert.equal(auditGate.gate.acceptedStatus, 'blocked');

  const blockedReview = {
    ...snapshot,
    ws22: {
      ...snapshot.ws22,
      ws21Evidence: {
        browserReport: snapshot.ws22.ws21Evidence.browserReport,
        visualReview: { ...clone(snapshot.ws22.ws21Evidence.visualReview), status: 'blocked' }
      }
    }
  };
  const visualGate = ws22.evaluateWs21Gate(blockedReview, matrix);
  assert.equal(visualGate.gate.ok, false);
  assert.ok(visualGate.gate.blockers.length > 0);
});

test('performance area fails target-met review when measured exceptions are recorded', () => {
  const report = clone(performanceReport);
  const failingMetrics = { ...report.pages[0].metrics, lcpMs: 9000 };
  const failingChecks = { ...report.pages[0].checks, lcp: false };
  report.pages[0].metrics = failingMetrics;
  report.pages[0].checks = failingChecks;
  report.pages[0].status = 'exception';
  report.pages[0].runs[0].lcpMs = 9000;
  report.pages[0].exceptions = [{
    metric: 'lcpMs',
    measured: 9000,
    threshold: 2500,
    operator: '<=',
    reason: 'measured_above_target'
  }];
  report.summary = ws22.buildWs22PerformanceSummary(report.pages);
  report.exceptions = report.pages.flatMap(page => page.exceptions.map(exception => ({ pageId: page.id, ...exception })));
  report.ok = report.summary.targetMet;
  report.performanceDigest = ws22.computeWs22PerformanceDigest(report);
  const validation = ws22.validateWs22PerformanceReport(report);
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.targetMet, false);
  assert.equal(validation.exceptions[0].metric, 'lcpMs');
  const area = ws22.evaluatePerformanceArea(validation);
  assert.equal(area.ok, false);
  assert.equal(area.targetMet, false);
  assert.ok(area.checks.some(check => check.findings.some(finding => finding.code === 'performance_target_exception')));

  const unmeasuredArea = ws22.evaluatePerformanceArea({
    ok: true,
    targetMet: false,
    exceptions: [{ pageId: 'industry-nonprofit:index', metric: 'measurement', reason: 'chromium_unavailable' }]
  });
  assert.equal(unmeasuredArea.ok, false);
  assert.ok(unmeasuredArea.checks.some(check => check.findings.some(finding => finding.code === 'performance_unmeasured')));
});

test('review validator refuses stale, tampered, callback and unknown-option evidence', () => {
  const stale = ws22.validateWs22ReviewReport(review, {
    expectedCatalogRevision: { ...matrix.catalogRevision, ws20PreviewDigest: '0'.repeat(64) }
  });
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some(entry => entry.code === 'stale_catalog_revision'));

  const tampered = clone(review);
  tampered.summary.passedChecks += 1;
  const tamperedResult = ws22.validateWs22ReviewReport(tampered);
  assert.equal(tamperedResult.ok, false);
  assert.ok(tamperedResult.errors.some(entry => entry.code === 'review_summary_mismatch'));

  const forgedReviewer = clone(review);
  forgedReviewer.reviewer = { ...forgedReviewer.reviewer, independent: false, identity: 'implementer' };
  forgedReviewer.reviewDigest = ws22.computeWs22ReviewDigest(forgedReviewer);
  const reviewerResult = ws22.validateWs22ReviewReport(forgedReviewer);
  assert.equal(reviewerResult.ok, false);
  assert.ok(reviewerResult.errors.some(entry => entry.code === 'invalid_independent_reviewer'));

  const leaked = clone(review);
  leaked.scopeKey = 'secret';
  leaked.reviewDigest = ws22.computeWs22ReviewDigest(leaked);
  const leakedResult = ws22.validateWs22ReviewReport(leaked);
  assert.equal(leakedResult.ok, false);
  assert.ok(leakedResult.errors.some(entry => entry.code === 'scope_key_leak'));

  let calls = 0;
  assert.throws(() => ws22.validateWs22ReviewReport(review, {
    performanceReport,
    onValid: () => { calls += 1; }
  }), /Unknown validateWs22ReviewReport option/);
  assert.equal(calls, 0);

  assert.throws(() => ws22.buildWs22Review({ snapshot, performanceReport, onReady: () => { calls += 1; } }), /Unknown buildWs22Review option/);
  assert.equal(calls, 0);
});
