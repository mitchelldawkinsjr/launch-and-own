// WS21 committed evidence integrity tests (M4 hub #313): browser report,
// screenshots, contact sheets, independent visual review, CI recording and
// upstream-defect scope gap.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws21 from '../../src/ws21-run/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const EVIDENCE = 'packages/site-spec/test/ws21-run/evidence';
const read = path => readFileSync(join(ROOT, path));
const readJson = path => JSON.parse(read(path));
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
const matrix = ws21.buildWs21Matrix();
const report = readJson(EVIDENCE + '/browser-report.json');
const review = readJson(EVIDENCE + '/visual-review.json');

test('committed browser report is complete, fresh and bound to exact catalog revision', () => {
  const validation = ws21.validateWs21BrowserReport(report, {
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  const dropped = structuredClone(report);
  dropped.findings[0].targets.pop();
  assert.equal(ws21.validateWs21BrowserReport(dropped).ok, false, 'an omitted failing audit is refused');
  assert.equal(report.auditCount, 282);
  assert.equal(report.targets.examples, 23);
  assert.equal(report.targets.modulePreviews, 70);
  assert.equal(report.targets.catalog, 1);
  assert.deepEqual(report.audits.filter(audit => audit.kind === 'example').length, 23 * 3);
  assert.deepEqual(report.audits.filter(audit => audit.kind === 'module').length, 70 * 3);
  assert.deepEqual(report.audits.filter(audit => audit.kind === 'catalog').length, 3);
  assert.equal(report.accessibility.certificationClaim, false);
  assert.equal(report.accessibility.automatedOnly, true);
  assert.match(report.accessibility.statement, /do not constitute WCAG certification/i);
  assert.equal(report.passedAudits, 254);
  assert.equal(report.failedAudits, 28);
  assert.deepEqual(report.checkFailures, {
    noHorizontalOverflow: 1,
    noBrokenHeadingWords: 10,
    noNarrowHeadingColumns: 10,
    noConsoleErrors: 3,
    axeWcag22Aa: 15
  });
  assert.equal(report.accessibility.violationCount, 15);
  assert.deepEqual(report.accessibility.violationsByRule, { 'color-contrast': 15 });
});

test('every retained screenshot and contact sheet matches its recorded digest', () => {
  let retained = 0;
  for (const audit of report.audits) {
    assert.ok(audit.screenshot, audit.targetId + ' has screenshot metadata');
    if (audit.screenshot.retained !== true) continue;
    retained += 1;
    const buffer = read(EVIDENCE + '/' + audit.screenshot.path);
    assert.equal(buffer.byteLength, audit.screenshot.bytes, audit.screenshot.path);
    assert.equal(sha256(buffer), audit.screenshot.sha256, audit.screenshot.path);
  }
  assert.equal(retained, report.screenshots.retainedCount);
  assert.ok(retained >= 19, 'keeps example home pages and mobile catalog defect evidence');
  assert.equal(report.contactSheets.length, 13);
  for (const sheet of report.contactSheets) {
    const buffer = read(EVIDENCE + '/' + sheet.path);
    assert.equal(buffer.byteLength, sheet.bytes, sheet.path);
    assert.equal(sha256(buffer), sheet.sha256, sheet.path);
  }
  const manifest = readJson(EVIDENCE + '/contact-sheets/manifest.json');
  assert.equal(manifest.sheets.length, 13);
  for (const sheet of manifest.sheets) {
    const recorded = report.contactSheets.find(entry => entry.path === sheet.path);
    assert.ok(recorded, sheet.path);
    assert.equal(recorded.sha256, sheet.sha256);
    assert.equal(recorded.bytes, sheet.bytes);
  }
});

test('independent visual review covers all six examples and all 35 variants', () => {
  const validation = ws21.validateWs21VisualReview(review, { report });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(review.reviewer.independent, true);
  assert.ok(review.reviewer.capabilities.includes('vision'));
  assert.equal(review.examples.length, 6);
  assert.equal(review.variants.length, 35);
  assert.equal(validation.status, review.status);
  assert.equal(review.status, 'blocked');
  assert.ok(review.examples.some(entry => entry.verdict === 'needs-fix'));
  assert.ok(review.variants.some(entry => entry.verdict === 'needs-fix'));
  assert.ok(review.findings.some(finding => finding.severity === 'serious' && finding.status === 'open'));
  for (const entry of review.examples.filter(entry => entry.id.startsWith('industry-'))) {
    assert.equal(typeof entry.directionMatch, 'boolean', entry.id + ' compared with approved direction');
  }
  // An honest mismatch stays valid evidence; passing on a mismatch or skipping the comparison does not.
  for (const patch of [{ verdict: 'pass', directionMatch: false }, { directionMatch: undefined }]) {
    const forged = structuredClone(review);
    Object.assign(forged.examples.find(entry => entry.id === 'industry-professional-services'), patch);
    assert.ok(ws21.validateWs21VisualReview(forged, { report }).errors
      .some(error => String(error.code ?? error).startsWith('visual_direction_mismatch')));
  }
  assert.deepEqual(
    review.inspection.contactSheets.map(sheet => sheet.path),
    report.contactSheets.map(sheet => sheet.path)
  );
});

test('current acceptance gate is blocked only by upstream-owned evidence-backed defects', () => {
  const gate = ws21.evaluateWs21Acceptance({ matrix, report, review });
  assert.equal(gate.ok, false);
  assert.equal(gate.acceptedStatus, 'blocked');
  assert.equal(gate.acceptedCatalogRevision, null);
  const blockerCodes = new Set(gate.blockers.map(blocker => blocker.code));
  for (const code of [
    'axeWcag22Aa',
    'noHorizontalOverflow',
    'noBrokenHeadingWords',
    'noNarrowHeadingColumns',
    'noConsoleErrors',
    'visual_review_blocked'
  ]) {
    assert.ok(blockerCodes.has(code), 'gate records blocker ' + code);
  }
  assert.ok(gate.blockers.some(blocker => blocker.code === 'axeWcag22Aa' && blocker.target === 'cta.split (fieldnote)'));
  assert.ok(gate.blockers.some(blocker => blocker.code === 'noBrokenHeadingWords' && blocker.target === 'hero.split (fieldnote)'));
});

// Skipped while run-ci is recording: it cannot assert on the report it is still writing.
test('committed CI recording passes every applicable existing and new command', { skip: process.env.WS21_CI_RECORDING === '1' }, () => {
  const ci = readJson(EVIDENCE + '/ci-report.json');
  assert.equal(ci.ok, true);
  assert.equal(ci.matrixDigest, matrix.matrixDigest);
  assert.deepEqual(ci.catalogRevision, matrix.catalogRevision);
  const ids = ci.commands.map(entry => entry.id);
  for (const required of [
    'ws18-ws20-suite',
    'ws21-suite',
    'site-spec-start',
    'site-spec-test',
    'root-test',
    'qa-distribution',
    'preflight-onboarding',
    'worker-syntax'
  ]) {
    assert.ok(ids.includes(required), 'CI recording includes ' + required);
  }
  assert.ok(ci.commands.every(entry => entry.ok === true && entry.exitCode === 0));
});
