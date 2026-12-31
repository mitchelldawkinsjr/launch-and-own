// WS31 offline CLI tests: real CLI run into a brand-new bundle directory,
// bundle/handoff verification, stale/tampered evidence refusals, early output
// refusal and usage errors. No network, provider, publication or deployment.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  WS31_CLI_SCHEMA,
  WS31_RELEASE_MATRIX_PATH,
  WS31_SCHEMA,
  WS31_VALIDATION_SCHEMA
} from '../../src/ws31-write/contract.js';
import { cleanSnapshot } from './snapshot.mjs';

const ROOT = cleanSnapshot();
const { computeWs31HandoffDigest } = await import(
  pathToFileURL(join(ROOT, 'packages/site-spec/src/ws31-write/handoff.js')));
const CLI = resolve(ROOT, 'packages/site-spec/src/ws31-write/cli.js');
const MATRIX_PATH = join(ROOT, WS31_RELEASE_MATRIX_PATH);
const sha256 = value => createHash('sha256').update(value).digest('hex');

function cleanEnv() {
  // node:sqlite prints an ExperimentalWarning on Node 22 (CI).
  const env = { PATH: process.env.PATH ?? '', NODE_NO_WARNINGS: '1' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

function runCli(args, timeout = 120000) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: cleanEnv(),
    encoding: 'utf8',
    timeout
  });
}

function headCommit() {
  return spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
}

test('CLI help and usage errors are explicit and never touch providers', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /cli\.js run \[--summary\] \[--out <new-directory>\]/);
  assert.match(help.stdout, /cli\.js verify --out <bundle-directory>/);
  assert.match(help.stdout, /no deployment, publication, provider call, pilot start/);
  assert.match(help.stdout, /release-matrix\.json change/);

  const verifyHelp = runCli(['verify', '--help']);
  assert.equal(verifyHelp.status, 0);
  assert.match(verifyHelp.stdout, /Usage:/);

  for (const [args, code] of [
    [['run', '--bogus'], 'unknown_option'],
    [['deploy'], 'unknown_option'],
    [['run', '--root'], 'invalid_options'],
    [['verify'], 'invalid_options'],
    [['verify', '--out', 'a', '--handoff', 'b'], 'invalid_options'],
    [['run', '--handoff', 'x.json'], 'unknown_option'],
    [['verify', '--out', 'x', '--summary'], 'unknown_option'],
    [['verify', '--out', 'x', '--expected-commit'], 'invalid_options']
  ]) {
    const result = runCli(args, 30000);
    assert.equal(result.status, 1, args.join(' '));
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.schema, WS31_CLI_SCHEMA);
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, code, args.join(' '));
  }

  // Early output refuses existing directory/parent without running providers.
  const result = runCli(['run', '--out', ROOT], 30000);
  assert.equal(result.status, 1);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.schema, WS31_CLI_SCHEMA);
  assert.equal(payload.error.code, 'output_exists');
});

test('CLI run writes a brand-new owner review bundle and verify enforces exact evidence', async (t) => {
  const matrixBefore = readFileSync(MATRIX_PATH);
  const matrixShaBefore = sha256(matrixBefore);
  const head = headCommit();
  const temp = await mkdtemp(join(tmpdir(), 'ws31-cli-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const bundleDir = join(temp, 'owner-review');

  // Missing parent is refused before running the full handoff.
  const missingParent = runCli(['run', '--out', join(temp, 'missing-parent', 'bundle')], 30000);
  assert.equal(missingParent.status, 1);
  assert.equal(JSON.parse(missingParent.stdout).error.code, 'output_parent_missing');

  const runResult = runCli(['run', '--out', bundleDir]);
  assert.equal(runResult.status, 0, runResult.stderr || runResult.stdout.slice(0, 500));
  assert.equal(runResult.stderr, '');
  const handoff = JSON.parse(runResult.stdout);
  assert.equal(handoff.schema, WS31_SCHEMA);
  assert.equal(handoff.ok, true);
  assert.equal(handoff.exactCommit, head);
  assert.equal(handoff.selfApproved, false);
  assert.equal(handoff.ownerAcceptanceRecorded, false);
  assert.equal(handoff.productionReady, false);
  assert.equal(handoff.releaseMatrix.changed, false);
  assert.equal(handoff.releaseMatrix.sha256, matrixShaBefore);
  assert.match(handoff.handoffDigest, /^[a-f0-9]{64}$/);
  assert.equal(handoff.productionReadiness.blockers.length > 0, true);
  assert.equal(handoff.pilotProposal.started, false);
  assert.equal(handoff.independentAcceptanceProposal.started, false);
  assert.equal(handoff.compatibility.ok, true);
  assert.equal(handoff.performance.ok, true);
  assert.ok(existsSync(join(bundleDir, 'handoff.json')));
  assert.ok(existsSync(join(bundleDir, 'handoff.md')));
  assert.ok(existsSync(join(bundleDir, 'registry.json')));
  assert.ok(existsSync(join(bundleDir, 'reports/compatibility.json')));
  assert.ok(existsSync(join(bundleDir, 'reports/performance.json')));
  assert.ok(existsSync(join(bundleDir, 'examples/preview/index.html')));
  assert.ok(existsSync(join(bundleDir, 'examples/site-source.zip')));
  assert.ok(existsSync(join(bundleDir, 'examples/site-static.zip')));
  assert.ok(existsSync(join(bundleDir, 'examples/source/build.mjs')));
  const bundleHandoffText = await readFile(join(bundleDir, 'handoff.json'), 'utf8');
  assert.deepEqual(JSON.parse(bundleHandoffText), handoff);

  const verifyResult = runCli(['verify', '--out', bundleDir]);
  assert.equal(verifyResult.status, 0, verifyResult.stderr || verifyResult.stdout.slice(0, 500));
  assert.equal(verifyResult.stderr, '');
  const verified = JSON.parse(verifyResult.stdout);
  assert.equal(verified.schema, WS31_VALIDATION_SCHEMA);
  assert.equal(verified.ok, true);
  assert.equal(verified.bundleVerified, true);
  assert.equal(verified.manifestVerified, true);
  assert.equal(verified.exactCommit, head);
  assert.equal(verified.expectedCommit, head);
  assert.equal(verified.expectedMatrixSha256, matrixShaBefore);
  assert.equal(verified.approvalRecorded, false);
  assert.equal(verified.productionReady, false);
  assert.ok(verified.filesChecked > 50);
  assert.deepEqual(verified.errors, []);
  assert.equal(await readFile(join(bundleDir, 'handoff.json'), 'utf8'), bundleHandoffText);

  const verifyFile = runCli(['verify', '--handoff', join(bundleDir, 'handoff.json')]);
  assert.equal(verifyFile.status, 0, verifyFile.stdout);
  const verifiedFile = JSON.parse(verifyFile.stdout);
  assert.equal(verifiedFile.ok, true);
  assert.equal(verifiedFile.handoffDigest, handoff.handoffDigest);
  assert.equal(verifiedFile.exactCommit, head);
  assert.equal(verifiedFile.bundleVerified, false);
  assert.equal(verifiedFile.manifestVerified, false);

  // Stale/substituted commit and digest expectations fail with exit 1.
  const staleCommit = runCli(['verify', '--out', bundleDir, '--expected-commit', '0'.repeat(40)]);
  assert.equal(staleCommit.status, 1);
  const stalePayload = JSON.parse(staleCommit.stdout);
  assert.equal(stalePayload.ok, false);
  assert.match(stalePayload.formattedErrors.join('\n'), /stale_commit/);

  const staleDigest = runCli(['verify', '--handoff', join(bundleDir, 'handoff.json'),
    '--expected-handoff-digest', 'f'.repeat(64)]);
  assert.equal(staleDigest.status, 1);
  assert.match(JSON.parse(staleDigest.stdout).formattedErrors.join('\n'), /stale_handoff_digest/);

  // Existing output directory is refused without modifying it.
  const runExisting = runCli(['run', '--out', bundleDir], 30000);
  assert.equal(runExisting.status, 1);
  assert.equal(JSON.parse(runExisting.stdout).error.code, 'output_exists');
  assert.equal(await readFile(join(bundleDir, 'handoff.json'), 'utf8'), bundleHandoffText);

  // Tampered bundle preview is refused by bundle verification.
  const previewPath = join(bundleDir, 'examples/preview/index.html');
  const originalPreview = await readFile(previewPath);
  await writeFile(previewPath, Buffer.concat([originalPreview, Buffer.from('<!-- changed -->')]));
  const tampered = runCli(['verify', '--out', bundleDir]);
  assert.equal(tampered.status, 1);
  const tamperedPayload = JSON.parse(tampered.stdout);
  assert.equal(tamperedPayload.ok, false);
  assert.match(tamperedPayload.formattedErrors.join('\n'), /bundle_file_mismatch|bundle_preview_mismatch/);

  // Tampered standalone handoff JSON is refused by --handoff verification.
  const badHandoffPath = join(temp, 'bad-handoff.json');
  const parsed = JSON.parse(bundleHandoffText);
  parsed.ownerAcceptanceRecorded = true;
  await writeFile(badHandoffPath, JSON.stringify(parsed, null, 2) + '\n');
  const badFile = runCli(['verify', '--handoff', badHandoffPath]);
  assert.equal(badFile.status, 1);
  assert.match(JSON.parse(badFile.stdout).formattedErrors.join('\n'), /owner_acceptance_recorded|handoff_digest_mismatch/);

  // A re-signed handoff generated from a dirty checkout is not exact-commit evidence.
  const dirty = JSON.parse(bundleHandoffText);
  dirty.commit.worktreeClean = false;
  dirty.handoffDigest = computeWs31HandoffDigest(dirty);
  await writeFile(badHandoffPath, JSON.stringify(dirty, null, 2) + '\n');
  const dirtyFile = runCli(['verify', '--handoff', badHandoffPath]);
  assert.equal(dirtyFile.status, 1);
  assert.match(JSON.parse(dirtyFile.stdout).formattedErrors.join('\n'), /dirty_worktree/);

  // Non-existent bundle directory fails cleanly.
  await mkdir(join(temp, 'empty-dir'));
  const emptyVerify = runCli(['verify', '--out', join(temp, 'empty-dir')]);
  assert.equal(emptyVerify.status, 1);
  assert.equal(JSON.parse(emptyVerify.stdout).ok, false);

  // Release matrix was never changed by any CLI command.
  assert.deepEqual(readFileSync(MATRIX_PATH), matrixBefore);
  assert.equal(sha256(readFileSync(MATRIX_PATH)), matrixShaBefore);
});
