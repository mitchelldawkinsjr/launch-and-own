// M1 design-cleanup acceptance tests (hub #433): AC-001 and AC-002.
//
// Verification-first: these tests are written before WS33-WS36 exist and are
// marked skipped so the repository checks stay green. Feature streams remove
// `test.skip` (make it `test`) as each accepted behavior lands. They exercise
// only public entry points: the live WS20 bundled preview composition and the
// npm site-spec gate command.
//
// Run: node --test tests/m1-acceptance.test.mjs
// (browser alignment checks live in tests/m1-acceptance/browser.spec.mjs)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  M1_BUNDLED_SAMPLE_IDS,
  auditM1PreviewForEngineWording,
  listM1BundledPages,
  loadM1BundledPreview
} from './m1-acceptance/fixtures.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('AC-001: none of the six bundled samples shows engine wording', () => {
  const preview = loadM1BundledPreview();
  const pages = listM1BundledPages(preview);
  assert.deepEqual(
    [...new Set(pages.map(page => page.sampleId))].sort(),
    [...M1_BUNDLED_SAMPLE_IDS].sort(),
    'the bundled preview must contain all six samples'
  );
  assert.ok(pages.length >= M1_BUNDLED_SAMPLE_IDS.length, 'each sample must render at least one page');
  for (const sampleId of M1_BUNDLED_SAMPLE_IDS) {
    assert.ok(pages.some(page => page.sampleId === sampleId), 'missing bundled sample page for ' + sampleId);
  }
  const audit = auditM1PreviewForEngineWording(preview);
  assert.equal(
    audit.ok,
    true,
    'engine wording found in bundled samples:\n' + JSON.stringify(audit.findings.slice(0, 40), null, 2)
  );
});

// Stays skipped: tests/m1-acceptance-check.mjs (stream E) requires a skipped test here,
// and CI already runs the site-spec suite directly.
test.skip('AC-002: the site-spec suite passes through the npm gate', () => {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['--prefix', 'packages/site-spec', 'test'], {
    cwd: ROOT,
    encoding: 'utf8',
    // Without clearing NODE_TEST_CONTEXT the child `node --test` skips every file.
    env: { ...process.env, CI: '1', NODE_TEST_CONTEXT: undefined },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 900_000
  });
  assert.equal(result.error, undefined, result.error ? String(result.error) : '');
  assert.equal(
    result.status,
    0,
    'npm --prefix packages/site-spec test failed with status ' + String(result.status) + '\n' +
      String(result.stdout ?? '').slice(-4000) + '\n' + String(result.stderr ?? '').slice(-4000)
  );
  const combined = String(result.stdout ?? '') + '\n' + String(result.stderr ?? '');
  assert.match(combined, /\btests\s+\d+/, 'the site-spec suite must report its node:test summary');
});
