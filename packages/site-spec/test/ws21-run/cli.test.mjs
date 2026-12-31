// WS21 CLI tests (M4 hub #313): matrix, verify, gate, query and tamper refusals.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws21 from '../../src/ws21-run/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws21-run/cli.mjs');
const EVIDENCE = join(ROOT, 'packages/site-spec/test/ws21-run/evidence');

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  });
}

test('cli matrix prints the deterministic QA matrix and supports --json', () => {
  const text = run(['matrix']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /WS21 QA matrix PASS/);
  assert.match(text.stdout, /35 variants \/ 18 families \/ 70 fixture cases/);
  const json = run(['matrix', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.catalog.variantCount, 35);
  assert.equal(parsed.checks.negativeSchema.caseCount, ws21.WS21_REQUIRED_NEGATIVE_CASES.length);
});

test('cli verify validates committed evidence and reports the blocked acceptance gate honestly', () => {
  const verified = run(['verify']);
  assert.equal(verified.status, 0, verified.stderr + verified.stdout);
  const parsed = JSON.parse(verified.stdout);
  assert.equal(parsed.evidenceValid, true);
  assert.equal(parsed.browserValidation.ok, true);
  assert.equal(parsed.reviewValidation.ok, true);
  assert.equal(parsed.reviewValidation.status, 'blocked');
  assert.deepEqual(parsed.fileErrors, []);
  assert.equal(parsed.acceptance.acceptedStatus, 'blocked');
  assert.equal(parsed.acceptance.acceptedCatalogRevision, null);
  assert.deepEqual(parsed.measuredCatalogRevision, parsed.acceptance.measuredCatalogRevision);

  const gate = run(['gate']);
  assert.equal(gate.status, 1, 'gate must fail while upstream defects are open');
  const gateJson = JSON.parse(gate.stdout);
  assert.equal(gateJson.acceptance.acceptedStatus, 'blocked');
  assert.ok(gateJson.acceptance.blockerCount > 0);
});

test('cli verify refuses stale, tampered or missing evidence', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'ws21-cli-evidence-'));
  try {
    cpSync(EVIDENCE, tempDir, { recursive: true });
    const reportPath = join(tempDir, 'browser-report.json');
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    const tampered = JSON.parse(JSON.stringify(report));
    tampered.catalogRevision.ws20PreviewDigest = '0'.repeat(64);
    writeFileSync(reportPath, JSON.stringify(tampered, null, 2) + '\n');
    const stale = run(['verify', '--evidence-dir', tempDir]);
    assert.equal(stale.status, 1);
    const staleJson = JSON.parse(stale.stdout);
    assert.equal(staleJson.evidenceValid, false);
    assert.ok(staleJson.browserValidation.errors.some(error => error.startsWith('stale_catalog_revision')));

    const tamperedScreenshot = JSON.parse(JSON.stringify(report));
    const retained = tamperedScreenshot.audits.find(audit => audit.screenshot?.retained === true);
    retained.screenshot.sha256 = '0'.repeat(64);
    writeFileSync(reportPath, JSON.stringify(tamperedScreenshot, null, 2) + '\n');
    const digestFail = run(['verify', '--evidence-dir', tempDir]);
    assert.equal(digestFail.status, 1);
    const digestJson = JSON.parse(digestFail.stdout);
    assert.ok(digestJson.fileErrors.some(error => error.code === 'retained_screenshot_digest_mismatch'));

    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    rmSync(join(tempDir, 'visual-review.json'));
    const missing = run(['verify', '--evidence-dir', tempDir]);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Missing file/);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('cli rejects unknown commands and options with bounded usage guidance', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /matrix/);
  assert.match(help.stdout, /verify/);
  assert.match(help.stdout, /gate/);
  assert.match(help.stdout, /browser/);
  assert.match(help.stdout, /ci/);
  const unknown = run(['nope']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown command/);
  const badArg = run(['matrix', '--wat']);
  assert.equal(badArg.status, 1);
  assert.match(badArg.stderr, /Unknown option/);
  const missingValue = run(['verify', '--evidence-dir']);
  assert.equal(missingValue.status, 1);
  assert.match(missingValue.stderr, /Missing value/);
});
