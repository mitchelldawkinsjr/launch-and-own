// WS29 offline CLI tests: running the full integration harness from the real
// CLI entry point, summary output, help and usage-error handling.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WS29_CLI_SCHEMA, WS29_REPORT_SCHEMA } from '../../src/ws29-integration/index.js';
import { formatWs29ReportSummary } from '../../src/ws29-integration/runner.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = resolve(ROOT, 'packages/site-spec/src/ws29-integration/cli.js');

function cleanEnv() {
  const env = { PATH: process.env.PATH ?? '' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: cleanEnv(),
    encoding: 'utf8',
    timeout: 120000
  });
}

test('CLI run executes the full offline integration harness and emits a passing JSON report', () => {
  const result = runCli(['run']);
  assert.equal(result.status, 0, result.stderr || result.stdout.slice(0, 500));
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.equal(report.schema, WS29_REPORT_SCHEMA);
  assert.equal(report.ok, true);
  assert.equal(report.summary.groupCount, 15);
  assert.equal(report.summary.groupPassed, 15);
  assert.equal(report.summary.checkFailed, 0);
  assert.equal(report.summary.negativeFailed, 0);
  assert.equal(report.summary.refusalSinkCalls, 0);
  assert.equal(report.summary.manifestHashesMatch, true);
  assert.equal(report.summary.cleanEnvironmentBuild, true);
  assert.equal(report.summary.fetchCalls, 0);
  assert.equal(report.verticalPresets.length, 5);
  assert.equal(report.routes.length, 2);
  assert.equal(report.contract.approvalRecorded, false);
  assert.equal(report.contract.publication, false);
  assert.equal(report.contract.deployment, false);
  assert.ok(report.negativeCases.every(entry => entry.ok === true));
  assert.ok(report.groups.every(group => group.ok === true));

  const summary = formatWs29ReportSummary(report);
  assert.match(summary, /WS29 integration QA: PASS/);
  assert.match(summary, /vertical presets: 5/);
  assert.match(summary, /route fixtures: 2/);
  assert.match(summary, /manifest hashes match: yes/);
  assert.match(summary, /clean build: passed/);
  assert.match(summary, /fetch calls: 0/);
});

test('CLI help and usage errors are explicit without touching providers', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /cli\.js run/);
  assert.match(help.stdout, /no deployment, publication, provider call or form send/);

  const unknown = runCli(['run', '--bogus']);
  assert.equal(unknown.status, 1);
  const unknownPayload = JSON.parse(unknown.stdout);
  assert.equal(unknownPayload.schema, WS29_CLI_SCHEMA);
  assert.equal(unknownPayload.ok, false);
  assert.equal(unknownPayload.error.code, 'unknown_option');

  const badCommand = runCli(['deploy']);
  assert.equal(badCommand.status, 1);
  const badCommandPayload = JSON.parse(badCommand.stdout);
  assert.equal(badCommandPayload.ok, false);
  assert.equal(badCommandPayload.error.code, 'unknown_option');

  const missingValue = runCli(['run', '--root']);
  assert.equal(missingValue.status, 1);
  const missingPayload = JSON.parse(missingValue.stdout);
  assert.equal(missingPayload.ok, false);
  assert.equal(missingPayload.error.code, 'invalid_options');
});
