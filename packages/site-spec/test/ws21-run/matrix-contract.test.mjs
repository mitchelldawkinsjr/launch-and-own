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
  assert.equal(matrix.catalogRevision.ws20CatalogDigest, 'bcd76831dab6cdfe82f9838a492ed5f6ff91d854439a3f666463fce72e38a747');
  assert.equal(matrix.catalogRevision.ws20ConfigDigest, '92eb5b2fecc7121ecd19baf0989599a480efcebe0698786a7130f6cf519919ef');
  assert.equal(matrix.catalogRevision.ws20RegistryDigest, '67f30aef4af55e389cb9a5b1eae1ae28d8cf49472a114766eae393d6c83f17eb');
  assert.equal(matrix.catalogRevision.ws20PreviewDigest, '3026128d240d420ab0ac22ecbf737983a664b60522968a7022d46287746bc4b1');
  assert.equal(matrix.catalogRevision.ws17RegistryDigest, '91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405');
  assert.equal(matrix.catalogRevision.ws17CatalogDigest, '5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5');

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
  assert.equal(matrix.checks.route.linkCount, 588);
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
  assert.equal(matrix.checks.asset.mediaFrames, 64);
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
  falsePass.ok = false;
  const falsePassResult = ws21.validateWs21BrowserReport(falsePass);
  assert.equal(falsePassResult.ok, false);
  assert.ok(falsePassResult.errors.some(entry => entry.code === 'report_ok_mismatch'));

  const tamperedAudit = clone(report);
  tamperedAudit.audits[0].checks.statusOk = false;
  const tamperedResult = ws21.validateWs21BrowserReport(tamperedAudit);
  assert.equal(tamperedResult.ok, false);
  assert.ok(tamperedResult.errors.some(entry => entry.code === 'audit_passed_mismatch'));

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

test('acceptance gate accepts the current clean evidence and blocks a needs-fix visual review', () => {
  const gate = ws21.evaluateWs21Acceptance({ matrix, report, review });
  assert.equal(gate.ok, true, JSON.stringify(gate.blockers));
  assert.equal(gate.acceptedStatus, 'accepted');
  assert.deepEqual(gate.acceptedCatalogRevision, matrix.catalogRevision);
  assert.deepEqual(gate.measuredCatalogRevision, matrix.catalogRevision);
  assert.equal(gate.blockerCount, 0);
  assert.deepEqual(gate.blockers, []);

  const blockedReview = clone(review);
  blockedReview.examples[0].verdict = 'needs-fix';
  blockedReview.status = 'blocked';
  const blockedGate = ws21.evaluateWs21Acceptance({ matrix, report, review: blockedReview });
  assert.equal(blockedGate.ok, false);
  assert.equal(blockedGate.acceptedStatus, 'blocked');
  assert.equal(blockedGate.acceptedCatalogRevision, null);
  assert.ok(blockedGate.blockers.some(blocker => blocker.code === 'visual_review_blocked'));
});
