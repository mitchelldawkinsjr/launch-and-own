// WS25 offline CLI tests: explicit opt-in required, JSON output, no files written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = resolve(ROOT, 'packages/site-spec/src/ws25-approved/cli.js');
const FIXTURE = resolve(ROOT, 'packages/site-spec/src/ws25-approved/fixtures/sample-brief.json');

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });
}

test('offline CLI requires explicit --enable and adapts the sample brief', () => {
  const refused = run(['--brief', FIXTURE]);
  assert.equal(refused.status, 1, refused.stderr);
  const refusedJson = JSON.parse(refused.stdout);
  assert.equal(refusedJson.ok, false);
  assert.equal(refusedJson.code, 'adapter_disabled');

  const adapted = run(['--brief', FIXTURE, '--enable']);
  assert.equal(adapted.status, 0, adapted.stderr);
  const payload = JSON.parse(adapted.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.result.schema, 'launch-and-own/ws25-brief-to-site-spec');
  assert.equal(payload.result.mode, 'manual');
  assert.equal(payload.result.aiUsed, false);
  assert.equal(payload.result.spec.version, 2);
  assert.equal(payload.result.spec.name, 'Alder & Rye');
  assert.equal(payload.result.spec.preset, 'fieldnote');
});

test('offline CLI reports argument and file errors as explicit JSON', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--brief/);

  const missing = run(['--brief', resolve(ROOT, 'packages/site-spec/src/ws25-approved/fixtures/missing.json')]);
  assert.equal(missing.status, 2);
  assert.equal(JSON.parse(missing.stdout).code, 'invalid_brief_file');

  const unknown = run(['--brief', FIXTURE, '--nope']);
  assert.equal(unknown.status, 2);
  assert.equal(JSON.parse(unknown.stdout).code, 'invalid_arguments');
});

test('F-001: CLI output omits credentials used as unknown brief keys, module keys or options', () => {
  const canary = 'ghp_' + 'a'.repeat(36);
  const dir = mkdtempSync(join(tmpdir(), 'ws25-'));
  const file = join(dir, 'brief.json');
  try {
    for (const [extra, args, status, code] of [
      [{ [canary]: 1 }, [], 1, 'unknown_field'],
      [{ modules: [{ id: 'hero.editorial', [canary]: 1 }] }, [], 1, 'module_field_not_allowed'],
      [{}, ['--' + canary], 2, 'invalid_arguments']
    ]) {
      writeFileSync(file, JSON.stringify({ name: 'Willow Studio', ...extra }));
      const result = run(['--brief', file, '--enable', ...args]);
      assert.equal(result.status, status);
      assert.equal(JSON.parse(result.stdout).code, code);
      assert.equal((result.stdout + result.stderr).includes('ghp_'), false, code + ' leaked');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
