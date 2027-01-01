// WS22 CLI, committed evidence freshness and performance-runner smoke tests
// (M4 hub #313, work thread #383).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws22 from '../../src/ws22-independent/index.mjs';
import { ws20 } from '../../src/ws22-independent/repository.mjs';
import * as ws21 from '../../src/ws21-run/index.mjs';
import { verifyWs22Evidence } from '../../src/ws22-independent/cli.mjs';
import { WS22_CI_COMMANDS } from '../../src/ws22-independent/run-checks.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws22-independent/cli.mjs');
const RUNNER = join(ROOT, 'packages/site-spec/test/ws22-independent/performance-qa.mjs');
const EVIDENCE = join(ROOT, 'packages/site-spec/test/ws22-independent/evidence');
const readJson = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024
  });
}

test('committed performance evidence is measured under recorded mobile conditions and binds live output', () => {
  const reportPath = join(EVIDENCE, 'performance-report.json');
  assert.equal(existsSync(reportPath), true, 'committed performance evidence exists');
  const report = readJson('packages/site-spec/test/ws22-independent/evidence/performance-report.json');
  const preview = ws20.composeWs20Preview();
  const landingPages = ws22.buildWs22LandingPages(preview);
  const matrix = ws21.buildWs21Matrix();
  const validation = ws22.validateWs22PerformanceReport(report, {
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest,
    expectedLandingPages: landingPages
  });
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(report.conditions.tool, 'lighthouse');
  assert.equal(report.conditions.toolAvailable, true);
  assert.equal(report.conditions.formFactor, 'mobile');
  assert.equal(report.conditions.throttlingMethod, 'simulate');
  assert.equal(report.conditions.screenEmulation.mobile, true);
  assert.equal(report.conditions.screenEmulation.width, 412);
  assert.equal(report.conditions.screenEmulation.height, 823);
  assert.equal(report.conditions.screenEmulation.deviceScaleFactor, 1.75);
  assert.ok(report.conditions.throttling.rttMs >= 150);
  assert.ok(report.conditions.throttling.throughputKbps <= 1638.4);
  assert.ok(report.conditions.throttling.cpuSlowdownMultiplier >= 4);
  assert.equal(report.conditions.server.host, '127.0.0.1');
  assert.equal(report.conditions.server.cacheControl, 'no-store');
  assert.equal(report.conditions.server.staticPreview, true);
  assert.equal(report.conditions.server.loopbackOnly, true);
  assert.match(report.conditions.recordedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(report.conditions.command.includes('lighthouse@' + report.conditions.lighthouseVersion));
  assert.equal(report.pages.length, 6);
  for (const [index, page] of report.pages.entries()) {
    assert.equal(page.measured, true, page.id + ' measured');
    assert.equal(page.status, 'pass', page.id + ' passes targets');
    assert.equal(page.pageSha256, landingPages[index].pageSha256);
    assert.equal(page.runs.length, report.conditions.runsPerPage);
    assert.equal(page.exceptions.length, 0);
    assert.ok(page.metrics.lighthousePerformanceScore >= 90, page.id + ' score');
    assert.ok(page.metrics.lcpMs <= 2500, page.id + ' LCP');
    assert.ok(page.metrics.cls <= 0.1, page.id + ' CLS');
  }
  assert.equal(validation.targetMet, true);
  assert.equal(report.ok, true);
  assert.equal(report.summary.status, 'target-met');
  assert.deepEqual(report.exceptions, []);
});

test('committed review, handoff and Markdown are fresh against live review and evidence', () => {
  const report = readJson('packages/site-spec/test/ws22-independent/evidence/performance-report.json');
  const reviewReport = readJson('packages/site-spec/test/ws22-independent/evidence/review-report.json');
  const handoff = readJson('packages/site-spec/test/ws22-independent/evidence/release-handoff.json');
  const markdown = readFileSync(join(EVIDENCE, 'release-handoff.md'), 'utf8');
  const verified = verifyWs22Evidence();
  assert.equal(verified.evidenceValid, true, JSON.stringify({ errors: verified.errors, performance: verified.performanceValidation, review: verified.reviewValidation, handoff: verified.handoffValidation }));
  assert.equal(verified.readyForOwnerReleaseReview, true);
  assert.equal(verified.reviewValidation.ok, true);
  assert.equal(verified.performanceValidation.ok, true);
  assert.equal(verified.performanceValidation.targetMet, true);
  assert.equal(verified.handoffValidation.ok, true);
  assert.equal(verified.handoffValidation.status, 'ready-for-owner-release-review');
  assert.equal(verified.freshness.liveFresh, true);
  assert.equal(verified.freshness.handoffFresh, true);
  assert.equal(verified.freshness.markdownFresh, true);
  assert.equal(reviewReport.reviewDigest, verified.liveReview.reviewDigest);
  assert.equal(handoff.reviewDigest, reviewReport.reviewDigest);
  assert.equal(handoff.performance.performanceDigest, report.performanceDigest);
  assert.equal(markdown, ws22.renderWs22ReleaseHandoffMarkdown(handoff));
  assert.equal(handoff.selfApproved, false);
  assert.equal(handoff.acceptanceRecorded, false);
  assert.equal(handoff.ownerReleaseApprovalRequired, true);
  assert.equal(handoff.releaseSections.evidence.ws20PreviewDigest, verified.liveReview.catalogRevision.ws20PreviewDigest);
});

test('cli review, verify, gate, handoff and help run offline and report the accepted revision', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /review/);
  assert.match(help.stdout, /verify/);
  assert.match(help.stdout, /gate/);
  assert.match(help.stdout, /performance/);
  assert.match(help.stdout, /handoff/);
  assert.match(help.stdout, /ci/);

  const reviewText = runCli(['review']);
  assert.equal(reviewText.status, 0, reviewText.stderr);
  assert.match(reviewText.stdout, /WS22 independent integration review PASS/);
  assert.match(reviewText.stdout, /WS21 gate: accepted/);

  const reviewJson = runCli(['review', '--json']);
  assert.equal(reviewJson.status, 0, reviewJson.stderr);
  const parsedReview = JSON.parse(reviewJson.stdout);
  assert.equal(parsedReview.ok, true);
  assert.equal(parsedReview.summary.passedAreas, 9);

  const verify = runCli(['verify']);
  assert.equal(verify.status, 0, verify.stderr + verify.stdout);
  const parsedVerify = JSON.parse(verify.stdout);
  assert.equal(parsedVerify.evidenceValid, true);
  assert.equal(parsedVerify.command, 'verify');

  const gate = runCli(['gate']);
  assert.equal(gate.status, 0, gate.stderr + gate.stdout);
  const parsedGate = JSON.parse(gate.stdout);
  assert.equal(parsedGate.gate.ok, true);
  assert.equal(parsedGate.gate.status, 'ready-for-owner-release-review');
  assert.deepEqual(parsedGate.gate.acceptedCatalogRevision, parsedGate.gate.measuredCatalogRevision);
  assert.equal(parsedGate.gate.acceptedCatalogRevision.ws20PreviewDigest, '60ce5c836d867ea55e90b2bda1d6db55dae0dc253501386aa17026e37900d1f2');
  assert.equal(parsedGate.gate.acceptedCatalogRevision.ws20CatalogDigest, '91b9a449403e45eb244dbf74ded8098994a0c11eba41d81b377201c0375d487c');

  const tempOut = mkdtempSync(join(tmpdir(), 'ws22-handoff-'));
  try {
    const written = runCli(['handoff', '--out', tempOut]);
    assert.equal(written.status, 0, written.stderr);
    const writtenJson = JSON.parse(readFileSync(join(tempOut, 'release-handoff.json'), 'utf8'));
    const committed = readJson('packages/site-spec/test/ws22-independent/evidence/release-handoff.json');
    assert.deepEqual(writtenJson, committed);
    assert.equal(
      readFileSync(join(tempOut, 'release-handoff.md'), 'utf8'),
      readFileSync(join(EVIDENCE, 'release-handoff.md'), 'utf8')
    );
  } finally {
    rmSync(tempOut, { recursive: true, force: true });
  }
});

test('cli refuses stale, tampered and missing evidence without mutating the committed evidence', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'ws22-cli-evidence-'));
  const originalReport = readFileSync(join(EVIDENCE, 'performance-report.json'), 'utf8');
  try {
    cpSync(EVIDENCE, tempDir, { recursive: true });

    const reportPath = join(tempDir, 'performance-report.json');
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    const tampered = clone(report);
    tampered.pages[0].metrics.lcpMs += 1;
    writeFileSync(reportPath, JSON.stringify(tampered, null, 2) + '\n');
    const digestFail = runCli(['verify', '--evidence-dir', tempDir]);
    assert.equal(digestFail.status, 1, digestFail.stdout + digestFail.stderr);
    const digestJson = JSON.parse(digestFail.stdout);
    assert.equal(digestJson.evidenceValid, false);
    assert.equal(digestJson.performanceValidation.ok, false);
    assert.ok(digestJson.performanceValidation.errors.some(error => error.includes('performance_digest_mismatch')));

    const stale = clone(report);
    stale.catalogRevision.ws20PreviewDigest = '0'.repeat(64);
    writeFileSync(reportPath, JSON.stringify(stale, null, 2) + '\n');
    const staleFail = runCli(['gate', '--evidence-dir', tempDir]);
    assert.equal(staleFail.status, 1);
    const staleJson = JSON.parse(staleFail.stdout);
    assert.equal(staleJson.gate.ok, false);
    assert.equal(staleJson.gate.status, 'blocked');
    assert.equal(staleJson.gate.acceptedCatalogRevision, null);
    assert.ok(staleJson.performanceValidation.errors.some(error => error.includes('stale_catalog_revision')));

    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    const reviewPath = join(tempDir, 'review-report.json');
    const reviewReport = JSON.parse(readFileSync(reviewPath, 'utf8'));
    const staleReview = clone(reviewReport);
    staleReview.summary.passedChecks -= 1;
    staleReview.reviewDigest = ws22.computeWs22ReviewDigest(staleReview);
    writeFileSync(reviewPath, JSON.stringify(staleReview, null, 2) + '\n');
    const reviewFail = runCli(['verify', '--evidence-dir', tempDir]);
    assert.equal(reviewFail.status, 1);
    const reviewJson = JSON.parse(reviewFail.stdout);
    assert.equal(reviewJson.evidenceValid, false);
    assert.equal(reviewJson.reviewValidation.ok, false);
    assert.equal(reviewJson.freshness.liveFresh, false);
    assert.ok(reviewJson.errors.some(entry => entry.code === 'stale_review_report'));

    writeFileSync(reviewPath, JSON.stringify(reviewReport, null, 2) + '\n');
    const handoffPath = join(tempDir, 'release-handoff.md');
    writeFileSync(handoffPath, 'stale markdown\n');
    const markdownFail = runCli(['verify', '--evidence-dir', tempDir]);
    assert.equal(markdownFail.status, 1);
    const markdownJson = JSON.parse(markdownFail.stdout);
    assert.equal(markdownJson.freshness.markdownFresh, false);
    assert.ok(markdownJson.errors.some(entry => entry.code === 'stale_release_handoff_markdown'));

    rmSync(join(tempDir, 'release-handoff.json'));
    const missing = runCli(['verify', '--evidence-dir', tempDir]);
    assert.equal(missing.status, 1);
    const missingJson = JSON.parse(missing.stdout);
    assert.ok(missingJson.errors.some(entry => entry.code === 'missing_release_handoff'));
    assert.equal(readFileSync(join(EVIDENCE, 'performance-report.json'), 'utf8'), originalReport);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('cli and performance runner reject unknown commands, options and invalid runs', () => {
  const unknown = runCli(['nope']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown command/);
  const badOption = runCli(['review', '--wat']);
  assert.equal(badOption.status, 1);
  assert.match(badOption.stderr, /Unknown option/);
  const missingValue = runCli(['verify', '--evidence-dir']);
  assert.equal(missingValue.status, 1);
  assert.match(missingValue.stderr, /Missing value/);

  const runnerEnv = { ...process.env, NODE_TEST_CONTEXT: '' };
  const help = spawnSync(process.execPath, [RUNNER, '--help'], { cwd: ROOT, encoding: 'utf8', env: runnerEnv });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /performance-qa\.mjs/);
  const badRuns = spawnSync(process.execPath, [RUNNER, '--runs', '0'], { cwd: ROOT, encoding: 'utf8', env: runnerEnv });
  assert.equal(badRuns.status, 1);
  assert.match(badRuns.stderr, /--runs must be an integer between 1 and 3/);
  const badVersion = spawnSync(process.execPath, [RUNNER, '--lighthouse-version', 'latest'], { cwd: ROOT, encoding: 'utf8', env: runnerEnv });
  assert.equal(badVersion.status, 1);
  assert.match(badVersion.stderr, /semver string/);
});

test('applicable CI command list records the full suites and gates without editing shared CI', () => {
  const ids = WS22_CI_COMMANDS.map(entry => entry.id);
  assert.deepEqual(ids, [
    'ws17-ws21-suite',
    'ws10-independent-suite',
    'ws22-suite',
    'site-spec-start',
    'site-spec-test',
    'root-test',
    'qa-distribution',
    'preflight-onboarding',
    'worker-syntax'
  ]);
  const commands = WS22_CI_COMMANDS.map(entry => entry.command).join('\n');
  assert.match(commands, /node --test packages\/site-spec\/test\/ws22-independent\/\*\.test\.mjs/);
  assert.match(commands, /npm --prefix packages\/site-spec test/);
  assert.match(commands, /\nnpm test\n/);
  assert.match(commands, /npm run qa:distribution/);
  assert.equal(ws22.WS22_CI_INTEGRATION.ciEditRequired, false);
  assert.equal(ws22.WS22_CI_INTEGRATION.discoveredTestGlob, 'packages/site-spec/test/ws22-independent/*.test.mjs');
});
