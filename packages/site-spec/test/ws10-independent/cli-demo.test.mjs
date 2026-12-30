// WS10 CLI, demo and check-runner adapter tests (M2 hub #313, work thread #336).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WS10_ACCEPTANCE_NOTICE,
  WS10_CLI_SCHEMA,
  WS10_CLI_VERSION,
  WS10_DEMO_SCHEMA,
  WS10_DEMO_VERSION,
  WS10_OWNER_ACCEPTANCE_SCHEMA,
  WS10_OWNER_ACCEPTANCE_VERSION,
  WS10_REQUIRED_CHECK_COMMANDS,
  buildCheckEvidence,
  validateCheckEvidence
} from '../../src/ws10-independent/index.mjs';
import { executeDefinition, runRequiredChecks } from '../../src/ws10-independent/run-checks.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws10-independent/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws10-independent/demo.mjs');
const COMMIT = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000
  });
}

function parseOk(result) {
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  return JSON.parse(result.stdout);
}

function writingSyntheticCheckEvidence(directory, commit = COMMIT) {
  const evidence = buildCheckEvidence(WS10_REQUIRED_CHECK_COMMANDS.map(definition => ({
    id: definition.id,
    status: definition.required ? 'passed' : 'skipped',
    exitCode: definition.required ? 0 : 1,
    stdoutSha256: 'c'.repeat(64),
    stdoutBytes: 64,
    stderrSha256: 'd'.repeat(64),
    stderrBytes: 0,
    reason: definition.required ? null : 'Test-only skipped optional browser rerun'
  })), commit);
  assert.equal(evidence.ok, true);
  const path = join(directory, 'synthetic-check-evidence.json');
  writeFileSync(path, JSON.stringify(evidence, null, 2));
  return path;
}

test('WS10 CLI catalog and review run offline with deterministic structured JSON', () => {
  const catalogA = runCli(['catalog']);
  const catalogOutput = parseOk(catalogA);
  assert.equal(catalogOutput.schema, WS10_CLI_SCHEMA);
  assert.equal(catalogOutput.version, WS10_CLI_VERSION);
  assert.equal(catalogOutput.command, 'catalog');
  assert.equal(catalogOutput.ok, true);
  assert.equal(catalogOutput.catalog.checks.length, 10);
  assert.equal(catalogOutput.catalog.contract.boundaries.canSelfApprove, false);
  assert.equal(runCli(['catalog']).stdout, catalogA.stdout);

  const reviewA = parseOk(runCli(['review', '--commit', COMMIT]));
  assert.equal(reviewA.schema, WS10_CLI_SCHEMA);
  assert.equal(reviewA.command, 'review');
  assert.equal(reviewA.ok, true, JSON.stringify(reviewA.report.summary));
  assert.equal(reviewA.commit, COMMIT);
  assert.equal(reviewA.report.schema, 'launch-and-own/ws10-review-report');
  assert.equal(reviewA.summary.failedChecks, 0);
  assert.equal(reviewA.report.sections.proofSites.ok, true);
  assert.equal(reviewA.report.sections.licenses.ok, true);
  assert.equal(reviewA.report.sections.checkEvidence.status, 'not-provided');
  assert.equal(reviewA.ownerAcceptance.status, 'pending-owner-acceptance');
  assert.equal(runCli(['review', '--commit', COMMIT]).stdout, runCli(['review', '--commit', COMMIT]).stdout);

  const requireChecks = runCli(['review', '--commit', COMMIT, '--require-checks']);
  assert.equal(requireChecks.status, 1);
  const requireOutput = JSON.parse(requireChecks.stdout);
  assert.equal(requireOutput.ok, false);
  assert.equal(requireOutput.report.sections.checkEvidence.status, 'checks-missing');
});

test('WS10 CLI proof, verify-proof, verify-acceptance and overwrite refusal work end to end', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws10-cli-'));
  try {
    const checkEvidencePath = writingSyntheticCheckEvidence(directory);
    const proofPath = join(directory, 'integration-proof.json');
    const proofResult = parseOk(runCli([
      'proof',
      '--commit', COMMIT,
      '--checks-file', checkEvidencePath,
      '--out', proofPath
    ]));
    assert.equal(proofResult.ok, true);
    assert.equal(proofResult.commit, COMMIT);
    assert.match(proofResult.proofDigest, /^[a-f0-9]{64}$/);
    assert.equal(proofResult.outputPath, proofPath);
    assert.equal(proofResult.ownerAcceptance.status, 'pending-owner-acceptance');
    assert.ok(existsSync(proofPath));
    const proof = JSON.parse(readFileSync(proofPath, 'utf8'));
    assert.equal(proof.proofDigest, proofResult.proofDigest);
    assert.equal(proof.status, 'pending-owner-acceptance');
    assert.equal(proof.review.sections.checkEvidence.status, 'checks-passed');

    const verified = parseOk(runCli([
      'verify-proof',
      '--proof', proofPath,
      '--commit', COMMIT,
      '--digest', proof.proofDigest
    ]));
    assert.equal(verified.ok, true);
    assert.equal(verified.status, 'proof-verified');

    const wrongCommitProof = runCli(['verify-proof', '--proof', proofPath, '--commit', 'b'.repeat(40)]);
    assert.equal(wrongCommitProof.status, 1);
    assert.ok(JSON.parse(wrongCommitProof.stdout).errors.some(error => error.code === 'stale_or_substituted_commit'));

    const wrongDigestProof = runCli(['verify-proof', '--proof', proofPath, '--digest', 'f'.repeat(64)]);
    assert.equal(wrongDigestProof.status, 1);
    assert.ok(JSON.parse(wrongDigestProof.stdout).errors.some(error => error.code === 'stale_or_substituted_proof_digest'));

    const acceptancePath = join(directory, 'owner-acceptance.json');
    const acceptance = {
      schema: WS10_OWNER_ACCEPTANCE_SCHEMA,
      version: WS10_OWNER_ACCEPTANCE_VERSION,
      notice: WS10_ACCEPTANCE_NOTICE,
      reviewer: 'Synthetic Test Owner',
      role: 'Repository owner (test fixture)',
      decision: 'approved',
      recordedAt: '2026-12-30',
      commit: COMMIT,
      proofDigest: proof.proofDigest,
      notes: 'Test-only synthetic approval fixture; not a real owner acceptance.'
    };
    writeFileSync(acceptancePath, JSON.stringify(acceptance, null, 2));
    const accepted = parseOk(runCli([
      'verify-acceptance',
      '--proof', proofPath,
      '--acceptance', acceptancePath,
      '--commit', COMMIT,
      '--digest', proof.proofDigest
    ]));
    assert.equal(accepted.ok, true);
    assert.equal(accepted.status, 'owner-accepted');
    assert.equal(accepted.commit, COMMIT);
    assert.equal(accepted.proofDigest, proof.proofDigest);

    const staleAcceptance = runCli([
      'verify-acceptance',
      '--proof', proofPath,
      '--acceptance', acceptancePath,
      '--commit', 'b'.repeat(40)
    ]);
    assert.equal(staleAcceptance.status, 1);
    assert.equal(JSON.parse(staleAcceptance.stdout).status, 'refused');

    const overwrite = runCli([
      'proof',
      '--commit', COMMIT,
      '--checks-file', checkEvidencePath,
      '--out', proofPath
    ]);
    assert.equal(overwrite.status, 2);
    assert.match(overwrite.stderr, /Refusing to overwrite existing proof file/);

    const badProofPath = join(directory, 'bad-proof.json');
    writeFileSync(badProofPath, JSON.stringify({ ...proof, commit: 'b'.repeat(40) }));
    const tampered = runCli(['verify-proof', '--proof', badProofPath, '--commit', COMMIT]);
    assert.equal(tampered.status, 1);
    assert.equal(JSON.parse(tampered.stdout).ok, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS10 CLI handles help, unknown commands, missing flags and invalid JSON with exit code 2', () => {
  const empty = spawnSync(process.execPath, [CLI], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(empty.status, 2);
  assert.match(empty.stdout, /Usage: node packages\/site-spec\/src\/ws10-independent\/cli\.mjs/);

  const help = runCli(['review', '--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node packages\/site-spec\/src\/ws10-independent\/cli\.mjs review/);

  const unknownCommand = runCli(['compose']);
  assert.equal(unknownCommand.status, 2);
  assert.match(unknownCommand.stderr, /Unknown command/);

  const unknownOption = runCli(['review', '--nope']);
  assert.equal(unknownOption.status, 2);
  assert.match(unknownOption.stderr, /Unknown option/);

  const missingProof = runCli(['verify-proof']);
  assert.equal(missingProof.status, 2);
  assert.match(missingProof.stderr, /--proof/);

  const missingAcceptance = runCli(['verify-acceptance', '--proof', 'x.json']);
  assert.equal(missingAcceptance.status, 2);
  assert.match(missingAcceptance.stderr, /--acceptance/);

  const directory = mkdtempSync(join(tmpdir(), 'ws10-cli-bad-'));
  try {
    const badJson = join(directory, 'bad.json');
    writeFileSync(badJson, '{not json');
    const invalid = runCli(['review', '--checks-file', badJson]);
    assert.equal(invalid.status, 2);
    assert.match(invalid.stderr, /Invalid JSON/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS10 demo runs the offline review, prints checks and writes optional new output directory', () => {
  const result = spawnSync(process.execPath, [DEMO], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  const plain = JSON.parse(result.stdout);
  assert.equal(plain.schema, WS10_DEMO_SCHEMA);
  assert.equal(plain.version, WS10_DEMO_VERSION);
  assert.equal(plain.ok, true);
  assert.ok(Object.values(plain.checks).every(Boolean), JSON.stringify(plain.checks));
  assert.equal(plain.checks.requiredCheckEvidenceNotFaked, true);
  assert.equal(plain.checks.ownerAcceptanceNotAutomated, true);
  assert.equal(plain.proofs.nonprofit.pageCount, 1);
  assert.equal(plain.proofs['home-services'].pageCount, 4);
  assert.equal(plain.proofs.nonprofit.markupErrorCount, 0);
  assert.equal(plain.proofs.nonprofit.browserEvidenceMatched, true);
  assert.equal(plain.licenses.dependencyCount, 5);
  assert.equal(plain.licenses.vendorFileCount, 13);
  assert.equal(plain.requiredChecks.filter(entry => entry.required).length, 9);
  assert.equal(plain.ownerAcceptance.status, 'pending-owner-acceptance');

  const directory = mkdtempSync(join(tmpdir(), 'ws10-demo-'));
  try {
    const outDir = join(directory, 'ws10-output');
    const written = spawnSync(process.execPath, [DEMO, '--out', outDir], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000
    });
    assert.equal(written.status, 0, written.stderr + '\n' + written.stdout);
    const output = JSON.parse(written.stdout);
    assert.equal(output.outputDirectory, outDir);
    for (const file of ['review-report.json', 'catalog.json', 'demo-summary.json']) {
      assert.ok(existsSync(join(outDir, file)), file + ' must be written');
    }
    const report = JSON.parse(readFileSync(join(outDir, 'review-report.json'), 'utf8'));
    assert.equal(report.ok, true);
    const catalog = JSON.parse(readFileSync(join(outDir, 'catalog.json'), 'utf8'));
    assert.equal(catalog.schema, 'launch-and-own/ws10-catalog');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('check-runner adapter executes safe commands, hashes output and maps optional missing Playwright to skipped', () => {
  const sha = value => createHash('sha256').update(value).digest('hex');
  const pass = executeDefinition({
    id: 'custom-probe',
    argv: [process.execPath, '-e', 'process.stdout.write("hello")']
  }, { root: ROOT });
  assert.equal(pass.status, 'passed');
  assert.equal(pass.exitCode, 0);
  assert.equal(pass.stdoutSha256, sha('hello'));
  assert.equal(pass.stdoutBytes, 5);
  assert.equal(pass.stderrSha256, sha(''));
  assert.equal(pass.stderrBytes, 0);
  assert.equal(pass.reason, null);

  const fail = executeDefinition({
    id: 'custom-fail',
    argv: [process.execPath, '-e', 'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)']
  }, { root: ROOT });
  assert.equal(fail.status, 'failed');
  assert.equal(fail.exitCode, 3);
  assert.equal(fail.reason, 'Command exited with code 3');
  assert.equal(fail.stdoutSha256, sha('out'));
  assert.equal(fail.stderrSha256, sha('err'));

  const missingPlaywright = executeDefinition({
    id: 'ws9-browser-evidence-live',
    argv: [process.execPath, '-e', 'process.stderr.write("Cannot find package \'playwright\'"); process.exit(1)']
  }, { root: ROOT });
  assert.equal(missingPlaywright.status, 'skipped');
  assert.match(missingPlaywright.reason, /Playwright/);

  const requiredMissing = executeDefinition({
    id: 'm0-ws2-define-check',
    argv: [process.execPath, '-e', 'process.stderr.write("Cannot find package \'playwright\'"); process.exit(1)']
  }, { root: ROOT });
  assert.equal(requiredMissing.status, 'failed');
  assert.match(requiredMissing.reason, /exited with code 1/);

  const definitions = WS10_REQUIRED_CHECK_COMMANDS;
  const injected = runRequiredChecks({
    root: ROOT,
    definitions,
    runner: definition => ({
      id: definition.id,
      status: definition.required ? 'passed' : 'skipped',
      exitCode: definition.required ? 0 : 1,
      stdoutSha256: 'a'.repeat(64),
      stdoutBytes: 10,
      stderrSha256: 'b'.repeat(64),
      stderrBytes: 0,
      reason: definition.required ? null : 'Test-only skipped optional browser rerun'
    })
  });
  assert.equal(injected.ok, true);
  assert.equal(validateCheckEvidence(injected).ok, true);
  assert.equal(injected.checks.length, 10);
  assert.equal(injected.checks.find(entry => entry.id === 'ws9-browser-evidence-live').status, 'skipped');

  const failedInjected = runRequiredChecks({
    root: ROOT,
    definitions,
    runner: definition => ({
      id: definition.id,
      status: definition.id === 'full-existing-suite' ? 'failed' : definition.required ? 'passed' : 'skipped',
      exitCode: definition.id === 'full-existing-suite' ? 1 : definition.required ? 0 : 1,
      stdoutSha256: 'a'.repeat(64),
      stdoutBytes: 10,
      stderrSha256: 'b'.repeat(64),
      stderrBytes: 0,
      reason: definition.id === 'full-existing-suite'
        ? 'Command exited with code 1'
        : definition.required ? null : 'Test-only skipped optional browser rerun'
    })
  });
  assert.equal(failedInjected.ok, false);
  assert.equal(validateCheckEvidence(failedInjected).ok, false);

  const withoutOptional = runRequiredChecks({
    root: ROOT,
    definitions,
    includeOptional: false,
    runner: definition => ({
      id: definition.id,
      status: 'passed',
      exitCode: 0,
      stdoutSha256: 'a'.repeat(64),
      stdoutBytes: 10,
      stderrSha256: 'b'.repeat(64),
      stderrBytes: 0,
      reason: null
    })
  });
  assert.equal(withoutOptional.ok, true);
  assert.equal(withoutOptional.checks.some(entry => entry.id === 'ws9-browser-evidence-live'), false);
});

test('proof refuses an unrelated SHA and stale checks without writing a file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws10-stale-'));
  try {
    const checks = writingSyntheticCheckEvidence(directory, '0'.repeat(40));
    const out = join(directory, 'proof.json');

    const stale = '0'.repeat(40);
    for (const commit of [stale, COMMIT]) {
      const result = runCli(['proof', '--commit', commit, '--checks-file', checks, '--out', out]);
      assert.notEqual(result.status, 0);
      assert.equal(existsSync(out), false);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('dirty checkout blocks check execution before the runner is called', () => {
  const root = mkdtempSync(join(tmpdir(), 'ws10-dirty-'));
  try {
    const git = (...args) => {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    };
    git('init');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      'commit', '--allow-empty', '--no-gpg-sign', '-m', 'fixture');
    writeFileSync(join(root, 'untracked.txt'), 'dirty');
    let calls = 0;
    assert.throws(() => runRequiredChecks({ root, runner: () => { calls++; } }), /clean checkout/);
    assert.equal(calls, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
