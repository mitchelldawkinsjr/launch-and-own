// WS11 CLI and demo adapter tests (hub #313).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WS11_APPROVAL_NOTICE,
  WS11_CLI_SCHEMA,
  WS11_CLI_VERSION,
  WS11_DEMO_SCHEMA,
  WS11_DEMO_VERSION,
  WS11_OWNER_APPROVAL_SCHEMA,
  WS11_OWNER_APPROVAL_VERSION,
  WS11_PLAN_SCOPE
} from '../../src/ws11-confirm/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI = join(ROOT, 'packages/site-spec/src/ws11-confirm/cli.mjs');
const DEMO = join(ROOT, 'packages/site-spec/src/ws11-confirm/demo.mjs');

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 20 * 1024 * 1024
  });
}

function runDemo(args) {
  return spawnSync(process.execPath, [DEMO, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 20 * 1024 * 1024
  });
}

function parseOk(result) {
  assert.equal(result.status, 0, result.stderr + '\n' + result.stdout);
  return JSON.parse(result.stdout);
}

test('WS11 CLI baseline, conventions, catalog and help run offline with deterministic JSON', () => {
  const baselineA = runCli(['baseline']);
  const baselineOutput = parseOk(baselineA);
  assert.equal(baselineOutput.schema, WS11_CLI_SCHEMA);
  assert.equal(baselineOutput.version, WS11_CLI_VERSION);
  assert.equal(baselineOutput.command, 'baseline');
  assert.equal(baselineOutput.ok, true, JSON.stringify(baselineOutput.baseline.errors));
  assert.match(baselineOutput.digest, /^[a-f0-9]{64}$/);
  assert.equal(baselineOutput.baseline.status, 'baseline-confirmed');
  assert.equal(baselineOutput.baseline.foundationVariants.length, 10);
  assert.equal(runCli(['baseline']).stdout, baselineA.stdout);

  const conventionsOutput = parseOk(runCli(['conventions']));
  assert.equal(conventionsOutput.command, 'conventions');
  assert.equal(conventionsOutput.ok, true, JSON.stringify(conventionsOutput.conventions?.errors));
  assert.equal(conventionsOutput.repository.ok, true);
  assert.equal(conventionsOutput.conventions.sections.repository.ok, true);
  assert.equal(conventionsOutput.conventions.status, 'conventions-confirmed');

  const catalogA = runCli(['catalog']);
  const catalogOutput = parseOk(catalogA);
  assert.equal(catalogOutput.command, 'catalog');
  assert.equal(catalogOutput.ok, true);
  assert.equal(catalogOutput.catalog.catalogMatrix.totalVariants, 35);
  assert.equal(catalogOutput.catalog.catalogMatrix.totalFamilies, 18);
  assert.equal(catalogOutput.catalog.catalogMatrix.acceptedCount, 10);
  assert.equal(catalogOutput.catalog.catalogMatrix.plannedCount, 25);
  assert.equal(catalogOutput.catalog.streams.length, 6);
  assert.equal(catalogOutput.catalog.planSummary.status, 'blocked-pending-m2-acceptance');
  assert.equal(catalogOutput.catalog.planSummary.canSelfApprove, false);
  assert.equal(runCli(['catalog']).stdout, catalogA.stdout);

  const help = spawnSync(process.execPath, [CLI, '--help'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /catalog/);
  assert.match(help.stdout, /verify-approval/);
  const noArgs = spawnSync(process.execPath, [CLI], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(noArgs.status, 2);
  assert.match(noArgs.stdout, /Usage:/);
  const unknown = spawnSync(process.execPath, [CLI, 'nope'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Unknown command/);
});

test('WS11 CLI plan writes only new output, verifies plan and verifies separate synthetic owner approval', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ws11-cli-'));
  try {
    const planPath = join(directory, 'plan.json');
    const planResult = parseOk(runCli(['plan', '--out', planPath]));
    assert.equal(planResult.command, 'plan');
    assert.equal(planResult.ok, true);
    assert.equal(planResult.status, 'blocked-pending-m2-acceptance');
    assert.match(planResult.planDigest, /^[a-f0-9]{64}$/);
    assert.equal(planResult.outputPath, planPath);
    assert.equal(planResult.ownerApproval.status, 'blocked-pending-m2-acceptance');
    assert.equal(planResult.plan.canSelfApprove, false);
    assert.equal(planResult.plan.catalog.totalVariants, 35);
    assert.ok(existsSync(planPath));
    const writtenPlan = JSON.parse(readFileSync(planPath, 'utf8'));
    assert.equal(writtenPlan.planDigest, planResult.planDigest);
    assert.equal(writtenPlan.status, 'blocked-pending-m2-acceptance');

    const overwrite = runCli(['plan', '--out', planPath]);
    assert.equal(overwrite.status, 2);
    assert.match(overwrite.stderr, /Refusing to overwrite existing plan file/);

    const verified = parseOk(runCli(['verify-plan', '--plan', planPath, '--digest', planResult.planDigest]));
    assert.equal(verified.command, 'verify-plan');
    assert.equal(verified.ok, true, JSON.stringify(verified.errors));
    assert.equal(verified.status, 'plan-verified');
    assert.equal(verified.liveBaselineMatches, true);

    const wrongDigest = runCli(['verify-plan', '--plan', planPath, '--digest', 'f'.repeat(64)]);
    assert.equal(wrongDigest.status, 1);
    assert.equal(JSON.parse(wrongDigest.stdout).ok, false);
    assert.ok(JSON.parse(wrongDigest.stdout).errors.some(error => error.code === 'stale_or_substituted_plan_digest'));

    const tamperedPath = join(directory, 'tampered-plan.json');
    writeFileSync(tamperedPath, JSON.stringify({ ...writtenPlan, status: 'owner-approved' }, null, 2));
    const tampered = runCli(['verify-plan', '--plan', tamperedPath]);
    assert.equal(tampered.status, 1);
    assert.ok(JSON.parse(tampered.stdout).errors.some(error => error.code === 'invalid_plan_status'));

    const approvalPath = join(directory, 'owner-approval.json');
    const approval = {
      schema: WS11_OWNER_APPROVAL_SCHEMA,
      version: WS11_OWNER_APPROVAL_VERSION,
      notice: WS11_APPROVAL_NOTICE,
      scope: WS11_PLAN_SCOPE,
      reviewer: 'Synthetic Test Owner',
      role: 'Repository owner (test fixture)',
      decision: 'approved',
      recordedAt: '2026-12-30',
      planDigest: planResult.planDigest,
      notes: 'Test-only synthetic approval fixture; not a real owner approval.'
    };
    writeFileSync(approvalPath, JSON.stringify(approval, null, 2));
    const blocked = runCli([
      'verify-approval',
      '--plan', planPath,
      '--approval', approvalPath,
      '--digest', planResult.planDigest
    ]);
    assert.equal(blocked.status, 1);
    const accepted = JSON.parse(blocked.stdout);
    assert.equal(accepted.ok, false);
    assert.ok(accepted.errors.some(error => error.code === 'm2_acceptance_required'));
    assert.equal(accepted.planDigest, planResult.planDigest);
    assert.equal(accepted.scope, WS11_PLAN_SCOPE);

    const staleApprovalPath = join(directory, 'stale-approval.json');
    writeFileSync(staleApprovalPath, JSON.stringify({ ...approval, planDigest: 'b'.repeat(64) }, null, 2));
    const stale = runCli(['verify-approval', '--plan', planPath, '--approval', staleApprovalPath]);
    assert.equal(stale.status, 1);
    assert.equal(JSON.parse(stale.stdout).status, 'refused');
    assert.ok(JSON.parse(stale.stdout).errors.some(error => error.code === 'plan_digest_mismatch'));

    const rejectedPath = join(directory, 'rejected-approval.json');
    writeFileSync(rejectedPath, JSON.stringify({ ...approval, decision: 'rejected' }, null, 2));
    const rejected = runCli(['verify-approval', '--plan', planPath, '--approval', rejectedPath]);
    assert.equal(rejected.status, 1);
    assert.ok(JSON.parse(rejected.stdout).errors.some(error => error.code === 'owner_not_approved'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('WS11 demo runs offline, prints checks and writes a new output directory on request', () => {
  const first = runDemo([]);
  const output = parseOk(first);
  assert.equal(output.schema, WS11_DEMO_SCHEMA);
  assert.equal(output.version, WS11_DEMO_VERSION);
  assert.equal(output.ok, true, JSON.stringify(output.checks));
  assert.equal(Object.values(output.checks).every(Boolean), true);
  assert.equal(output.baseline.ok, true);
  assert.equal(output.baseline.foundationVariantIds.length, 10);
  assert.equal(output.conventions.ok, true);
  assert.equal(output.catalog.totalVariants, 35);
  assert.equal(output.catalog.totalFamilies, 18);
  assert.equal(output.catalog.acceptedCount, 10);
  assert.equal(output.catalog.plannedCount, 25);
  assert.equal(output.catalog.streams.length, 6);
  assert.equal(output.appearanceDirection.status, 'final-original-appearance-direction-for-M3');
  assert.equal(output.appearanceDirection.familyDirectionCount, 18);
  assert.equal(output.plan.status, 'blocked-pending-m2-acceptance');
  assert.equal(output.plan.canSelfApprove, false);
  assert.equal(output.ownerApproval.status, 'blocked-pending-m2-acceptance');
  assert.equal(runDemo([]).stdout, first.stdout);

  const directory = mkdtempSync(join(tmpdir(), 'ws11-demo-'));
  try {
    const outDir = join(directory, 'out');
    const withOut = parseOk(runDemo(['--out', outDir]));
    assert.equal(withOut.ok, true);
    assert.equal(withOut.outputDirectory, outDir);
    for (const file of [
      'baseline-report.json',
      'conventions-report.json',
      'catalog.json',
      'plan.json',
      'demo-summary.json'
    ]) {
      assert.ok(existsSync(join(outDir, file)), file + ' should be written');
    }
    const savedPlan = JSON.parse(readFileSync(join(outDir, 'plan.json'), 'utf8'));
    assert.equal(savedPlan.planDigest, withOut.plan.planDigest);
    assert.equal(savedPlan.status, 'blocked-pending-m2-acceptance');
    const refused = runDemo(['--out', outDir]);
    assert.notEqual(refused.status, 0);
    const badArgs = runDemo(['--out']);
    assert.notEqual(badArgs.status, 0);
    assert.match(badArgs.stderr, /Usage:/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
