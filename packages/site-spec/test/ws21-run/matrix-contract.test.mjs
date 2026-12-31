// WS21 offline matrix, contract and tamper-resistance tests (M4 hub #313).
// Pure tests run without installed dependencies so the site-spec CI job
// discovers them automatically.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws21 from '../../src/ws21-run/index.mjs';
import { ws17 } from '../../src/ws21-run/repository.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const readJson = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const matrix = ws21.buildWs21Matrix();
const report = readJson('packages/site-spec/test/ws21-run/evidence/browser-report.json');
const review = readJson('packages/site-spec/test/ws21-run/evidence/visual-review.json');

test('offline QA matrix passes module, route, asset and negative-schema checks with exact catalog revision', () => {
  assert.equal(matrix.ok, true, matrix.problems.join(', '));
  assert.equal(matrix.schema, ws21.WS21_MATRIX_SCHEMA);
  assert.equal(matrix.version, ws21.WS21_MATRIX_VERSION);
  assert.match(matrix.matrixDigest, /^[a-f0-9]{16}$/);

  // Exact measured WS20 catalog revision (also pinned by WS20 snapshot tests).
  assert.equal(matrix.catalogRevision.ws20CatalogDigest, '9fe6b1933457e19964a05333339ced4e27021010266e29fa702925fe0f5e9b9a');
  assert.equal(matrix.catalogRevision.ws20ConfigDigest, '8ab9125cd4af1e72681a3249f582b415c27b1b11bafc945786ee43f35a08a230');
  assert.equal(matrix.catalogRevision.ws20RegistryDigest, '701ec2f7d5bdef3d1de712e6fa632f94917c34283e96b8682c04545895b407bf');
  assert.equal(matrix.catalogRevision.ws20PreviewDigest, '6cea869671ccf3645ba11e0f7a6f79e070b7fad8f49cd46a2bd45e45192caff9');
  assert.equal(matrix.catalogRevision.ws17RegistryDigest, '91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405');
  assert.equal(matrix.catalogRevision.ws17CatalogDigest, 'dcaa539faa0d44b1c05be5544bdcbd156e7114158b09f54703a4dbaa8a2abf10');

  assert.deepEqual(matrix.checks.module, {
    ok: true,
    variantCount: 35,
    familyCount: 18,
    fixtureCaseCount: 70
  });
  assert.equal(matrix.catalog.variantCount, 35);
  assert.equal(matrix.catalog.variants.length, 35);
  assert.deepEqual(matrix.catalog.variantIds, [...ws17.WS17_VARIANT_IDS]);
  for (const variant of matrix.catalog.variants) {
    assert.equal(variant.presets.length, 2, variant.id + ' has both preset previews');
    assert.equal(variant.previewPaths.length, 2);
    assert.equal(variant.fixtureCaseIds.length, 2);
    assert.equal(variant.version, 1);
    assert.equal(variant.schemaVersion, 1);
  }

  assert.equal(matrix.checks.route.ok, true);
  assert.equal(matrix.checks.route.siteCount, 6);
  assert.equal(matrix.checks.route.pageCount, 23);
  assert.equal(matrix.checks.route.routeCount, 23);
  assert.equal(matrix.checks.route.linkCount, 634);
  assert.equal(matrix.checks.route.fragmentCount, 64);
  assert.deepEqual(matrix.checks.route.brokenLinks, []);
  const byId = Object.fromEntries(matrix.examples.map(example => [example.id, example]));
  assert.equal(byId['industry-nonprofit'].layout, 'single-page');
  assert.equal(byId['industry-nonprofit'].pageCount, 1);
  assert.equal(byId['industry-home-services'].pageCount, 4);
  assert.equal(byId['industry-wellness-creator'].pageCount, 4);
  assert.equal(byId['industry-professional-services'].pageCount, 4);
  assert.equal(byId['site-multi-page-fieldnote'].pageCount, 9);
  assert.equal(byId['site-single-page-signal'].pageCount, 1);
  assert.ok(matrix.examples.every(example => example.previewRoot === 'sites/' + example.id + '/'));

  assert.equal(matrix.checks.asset.ok, true);
  assert.equal(matrix.checks.asset.htmlFileCount, 94);
  assert.equal(matrix.checks.asset.mediaFrames, 92);
  assert.equal(matrix.checks.asset.issueCount, 0);
  assert.equal(matrix.assets.ownedArtwork.industryPresetCount, 4);

  assert.equal(matrix.checks.negativeSchema.ok, true);
  assert.equal(matrix.checks.negativeSchema.caseCount, ws21.WS21_REQUIRED_NEGATIVE_CASES.length);
  assert.equal(matrix.checks.negativeSchema.allRefused, true);
  assert.deepEqual(matrix.negativeCases.map(entry => entry.id), [...ws21.WS21_REQUIRED_NEGATIVE_CASES]);
  for (const entry of matrix.negativeCases) {
    assert.equal(entry.refused, true, entry.id + ' must be refused');
    assert.ok(entry.observedCodes.length > 0 || entry.id === 'ws20_unknown_option_before_callback', entry.id + ' records observed codes');
  }
  const rights = matrix.negativeCases.find(entry => entry.id === 'ws18_unsupported_media_rights');
  assert.equal(rights.callbackNotCalled, true);
  assert.equal(rights.callbackCalls, 0);
  const unknownOption = matrix.negativeCases.find(entry => entry.id === 'ws20_unknown_option_before_callback');
  assert.equal(unknownOption.callbackNotCalled, true);
  assert.equal(unknownOption.callbackCalls, 0);
});

test('matrix summary is deterministic and states its evidence limits', () => {
  const again = ws21.buildWs21Matrix();
  assert.equal(again.matrixDigest, matrix.matrixDigest);
  const summary = ws21.formatWs21MatrixSummary(matrix);
  assert.match(summary, /WS21 QA matrix PASS/);
  assert.match(summary, /35 variants \/ 18 families \/ 70 fixture cases/);
  assert.match(summary, /6 examples \/ 23 pages/);
  assert.match(matrix.notice, /not accessibility certification/i);
  assert.equal(ws21.WS21_ACCESSIBILITY_TARGET.certificationClaim, false);
  assert.equal(ws21.WS21_ACCESSIBILITY_TARGET.standard, 'WCAG 2.2 AA');
  assert.deepEqual(ws21.WS21_VIEWPORTS.map(viewport => viewport.width), [375, 768, 1440]);
  assert.deepEqual([...ws21.WS21_AXE_TAGS], ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
});

test('browser report validator accepts exact evidence and refuses stale, substituted or false-passing evidence', () => {
  const valid = ws21.validateWs21BrowserReport(report, {
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest
  });
  assert.equal(valid.ok, true, valid.formattedErrors.join('\n'));
  assert.match(valid.reportDigest, /^[a-f0-9]{16}$/);

  const staleCatalog = ws21.validateWs21BrowserReport(report, {
    expectedCatalogRevision: { ...matrix.catalogRevision, ws20PreviewDigest: '0'.repeat(64) }
  });
  assert.equal(staleCatalog.ok, false);
  assert.ok(staleCatalog.errors.some(entry => entry.code === 'stale_catalog_revision'));

  const staleMatrix = ws21.validateWs21BrowserReport(report, {
    expectedMatrixDigest: '0'.repeat(16)
  });
  assert.equal(staleMatrix.ok, false);
  assert.ok(staleMatrix.errors.some(entry => entry.code === 'stale_matrix_digest'));

  const falsePass = clone(report);
  falsePass.ok = true;
  const falsePassResult = ws21.validateWs21BrowserReport(falsePass);
  assert.equal(falsePassResult.ok, false);
  assert.ok(falsePassResult.errors.some(entry => entry.code === 'report_ok_mismatch'));

  const tamperedAudit = clone(report);
  const failedAudit = tamperedAudit.audits.find(audit => audit.checks.axeWcag22Aa === false);
  failedAudit.checks.axeWcag22Aa = true;
  failedAudit.violations = [];
  const tamperedResult = ws21.validateWs21BrowserReport(tamperedAudit);
  assert.equal(tamperedResult.ok, false);

  const leakedScope = clone(report);
  leakedScope.note = 'scopeKey';
  const leakedResult = ws21.validateWs21BrowserReport(leakedScope);
  assert.equal(leakedResult.ok, false);
  assert.ok(leakedResult.errors.some(entry => entry.code === 'scope_key_leak'));

  let calls = 0;
  assert.throws(() => ws21.validateWs21BrowserReport(report, {
    onValid: () => { calls += 1; }
  }), /Unknown validateWs21BrowserReport option/);
  assert.equal(calls, 0);
});

test('visual review validator requires an independent vision reviewer, full coverage and digest binding', () => {
  const valid = ws21.validateWs21VisualReview(review, { report });
  assert.equal(valid.ok, true, valid.formattedErrors.join('\n'));
  assert.equal(valid.status, review.status);

  const wrongReviewer = clone(review);
  wrongReviewer.reviewer.independent = false;
  assert.equal(ws21.validateWs21VisualReview(wrongReviewer, { report }).ok, false);

  const implementer = clone(review);
  implementer.reviewer.identity = 'implementer';
  const implementerResult = ws21.validateWs21VisualReview(implementer, { report });
  assert.equal(implementerResult.ok, false);
  assert.ok(implementerResult.errors.some(entry => entry.code === 'invalid_independent_reviewer'));

  const missingVariant = clone(review);
  missingVariant.variants = missingVariant.variants.slice(0, 34);
  const missingResult = ws21.validateWs21VisualReview(missingVariant, { report });
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(entry => entry.code === 'variant_review_ids_mismatch'));

  const notVision = clone(review);
  notVision.reviewer.capabilities = ['text'];
  const visionResult = ws21.validateWs21VisualReview(notVision, { report });
  assert.equal(visionResult.ok, false);
  assert.ok(visionResult.errors.some(entry => entry.code === 'invalid_independent_reviewer'));

  const substitutedSheets = clone(review);
  substitutedSheets.inspection.contactSheets[0].sha256 = '0'.repeat(64);
  const sheetResult = ws21.validateWs21VisualReview(substitutedSheets, { report });
  assert.equal(sheetResult.ok, false);
  assert.ok(sheetResult.errors.some(entry => entry.code === 'review_sheets_mismatch'));

  const wrongStatus = clone(review);
  wrongStatus.status = review.status === 'accepted' ? 'blocked' : 'accepted';
  const statusResult = ws21.validateWs21VisualReview(wrongStatus, { report });
  assert.equal(statusResult.ok, false);
  assert.ok(statusResult.errors.some(entry => entry.code === 'review_status_mismatch'));

  const directionMiss = clone(review);
  const industry = directionMiss.examples.find(entry => entry.id === 'industry-nonprofit');
  Object.assign(industry, { verdict: 'pass', directionMatch: false });
  const directionResult = ws21.validateWs21VisualReview(directionMiss, { report });
  assert.equal(directionResult.ok, false);
  assert.ok(directionResult.errors.some(entry => entry.code === 'visual_direction_mismatch'));

  let calls = 0;
  assert.throws(() => ws21.validateWs21VisualReview(review, {
    report,
    onValid: () => { calls += 1; }
  }), /Unknown validateWs21VisualReview option/);
  assert.equal(calls, 0);
});

test('acceptance gate blocks current upstream defects and accepts a clean synthetic evidence set', () => {
  const gate = ws21.evaluateWs21Acceptance({ matrix, report, review });
  assert.equal(gate.ok, false);
  assert.equal(gate.acceptedStatus, 'blocked');
  assert.equal(gate.acceptedCatalogRevision, null);
  assert.deepEqual(gate.measuredCatalogRevision, matrix.catalogRevision);
  const checks = new Set(gate.blockers.map(blocker => blocker.code));
  assert.ok(checks.has('axeWcag22Aa'));
  assert.ok(checks.has('noHorizontalOverflow'));
  assert.ok(checks.has('noConsoleErrors'));

  // Synthetic clean evidence demonstrates the gate accepts only when all
  // checks and independent visual verdicts are green, bound to the revision.
  const cleanReport = clone(report);
  for (const audit of cleanReport.audits) {
    for (const check of ws21.WS21_CHECKS) audit.checks[check] = true;
    audit.passed = true;
    audit.violations = [];
  }
  cleanReport.passedAudits = cleanReport.auditCount;
  cleanReport.failedAudits = 0;
  cleanReport.checkFailures = {};
  cleanReport.findings = [];
  cleanReport.accessibility.violationCount = 0;
  cleanReport.accessibility.violationsByRule = {};
  cleanReport.ok = true;
  const cleanReview = clone(review);
  cleanReview.status = 'accepted';
  cleanReview.findings = [];
  for (const entry of cleanReview.examples) {
    entry.verdict = 'pass';
    if (entry.id.startsWith('industry-')) entry.directionMatch = true;
  }
  for (const entry of cleanReview.variants) entry.verdict = 'pass';
  const cleanGate = ws21.evaluateWs21Acceptance({ matrix, report: cleanReport, review: cleanReview });
  assert.equal(cleanGate.ok, true, JSON.stringify(cleanGate.blockers));
  assert.equal(cleanGate.acceptedStatus, 'accepted');
  assert.deepEqual(cleanGate.acceptedCatalogRevision, matrix.catalogRevision);
});
