// WS21 opt-in live browser QA test (M4 hub #313).
//
// The site-spec CI job runs without installed dependencies, so the full
// Playwright + axe-core run is opt-in: set WS21_LIVE_BROWSER=1 after
// `npm ci && npx playwright install chromium` at repository root. The
// committed browser-report.json is verified offline in evidence-files.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws21 from '../../src/ws21-run/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SCRIPT = join(ROOT, 'packages/site-spec/test/ws21-run/browser-qa.mjs');

test('live Playwright + axe-core browser audit covers 282 audits across 375/768/1440', async t => {
  if (process.env.WS21_LIVE_BROWSER !== '1') {
    t.skip('Set WS21_LIVE_BROWSER=1 with Playwright and axe-core installed to run the live browser audit');
    return;
  }
  let playwrightAvailable = true;
  try {
    await import('playwright');
    await import('axe-core');
  } catch {
    playwrightAvailable = false;
  }
  if (!playwrightAvailable) {
    t.skip('Playwright/axe-core are not installed in this environment');
    return;
  }
  const evidenceDir = mkdtempSync(join(tmpdir(), 'ws21-live-evidence-'));
  try {
    const run = spawnSync(process.execPath, [SCRIPT, '--evidence-dir', evidenceDir], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, NODE_TEST_CONTEXT: '' },
      maxBuffer: 32 * 1024 * 1024
    });
    assert.ok(run.status === 0 || run.status === 1, run.stderr);
    const reportPath = join(evidenceDir, 'browser-report.json');
    assert.equal(existsSync(reportPath), true, 'browser report is written even when defects are found');
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    const matrix = ws21.buildWs21Matrix();
    const validation = ws21.validateWs21BrowserReport(report, {
      expectedCatalogRevision: matrix.catalogRevision,
      expectedMatrixDigest: matrix.matrixDigest
    });
    assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
    assert.equal(report.auditCount, 282);
    assert.equal(report.targets.examples, 23);
    assert.equal(report.targets.modulePreviews, 70);
    assert.equal(report.accessibility.certificationClaim, false);
    assert.equal(run.status, report.ok ? 0 : 1);
  } finally {
    rmSync(evidenceDir, { recursive: true, force: true });
  }
});
