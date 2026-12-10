// WS14 — the independent review record, its refusals and the report.
//
// These are negative controls: each test proves the review would *not* certify
// a review that is missing a category, underpowered, leaking or malformed.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  THREAT_CATEGORIES,
  assertRedacted,
  assertReviewPassed,
  buildSecurityReview,
  formatReview,
  probeResult,
  reviewExitCode,
  reviewToJson,
  scanIndependence,
  validateEvidence,
  validateProbeResult
} from '../../onboarding/ws14-security/index.mjs';
import { runProbes } from './runner.mjs';

const GENERATED = '2026-12-09T00:00:00.000Z';

function greenScan() {
  return scanIndependence({
    files: [
      { path: 'src/ws2-provisioning/engine.mjs', text: 'export const x = 1;\n' },
      {
        path: 'onboarding/ws5-lifecycle/lifecycle.mjs',
        text: 'import { x } from "../../src/ws2-provisioning/index.mjs";\nexport const y = x;\n'
      },
      {
        path: 'onboarding/worker.mjs',
        text: 'import { a } from "./launch-jobs.mjs";\nexport default { fetch() {} };\n'
      },
      {
        path: 'onboarding/launch-jobs.mjs',
        text: 'export const a = 1;\n'
      },
      {
        path: 'tests/ws14-security/support.mjs',
        text: 'import { digestOf } from "../../src/ws2-provisioning/index.mjs";\n' +
          'import { createProvisioningEngine } from "../../onboarding/ws4-orchestration/index.mjs";\n'
      }
    ]
  });
}

function synthetic(category, index = 0, status = 'pass') {
  const id = 'synthetic.' + category.replace(/_/g, '-') + '-' + index;
  return probeResult({
    id,
    category,
    requirement: THREAT_CATEGORIES.find(item => item.id === category).requirement,
    status,
    evidence: [{ kind: 'check', name: 'observed', ok: status === 'pass' }]
  });
}

function completeProbes() {
  const probes = [];
  for (const category of THREAT_CATEGORIES) {
    const needed = Math.max(category.minimumProbes, 1);
    for (let index = 0; index < needed; index += 1) {
      probes.push(synthetic(category.id, index));
    }
  }
  return probes;
}

test('a complete, green review passes', () => {
  const review = buildSecurityReview({
    probes: completeProbes(), independence: greenScan(), generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'passed', JSON.stringify(review.findings));
  assert.equal(review.counts.covered, THREAT_CATEGORIES.length);
  assertReviewPassed(review);
});

test('a missing category blocks the verdict with a finding', () => {
  const probes = completeProbes().filter(probe => probe.category !== 'rollback_safety');
  const review = buildSecurityReview({
    probes, independence: greenScan(), generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'blocked');
  assert.ok(review.findings.some(finding => finding.code === 'category_uncovered' &&
    finding.category === 'rollback_safety'));
  assert.throws(() => assertReviewPassed(review), error => error.code === 'review_not_passed');
});

test('an underpowered category blocks the verdict', () => {
  const probes = completeProbes().filter(probe =>
    probe.category !== 'interrupted_execution' || probe.id.endsWith('-0'));
  const review = buildSecurityReview({
    probes, independence: greenScan(), generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'blocked');
  assert.ok(review.findings.some(finding => finding.code === 'category_underpowered' &&
    finding.category === 'interrupted_execution'));
});

test('a failed probe fails the verdict and reports it', () => {
  const probes = completeProbes();
  probes.push(synthetic('rollback_safety', 99, 'fail'));
  const review = buildSecurityReview({
    probes, independence: greenScan(), generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'failed');
  assert.ok(review.findings.some(finding => finding.code === 'probe_failed'));
  assert.equal(reviewExitCode(review), 1);
});

test('a failed independence scan fails the verdict', () => {
  const failing = scanIndependence({
    files: [
      { path: 'src/ws2-provisioning/engine.mjs', text: 'await fetch("x");\n' },
      { path: 'onboarding/worker.mjs', text: 'export default { fetch() {} };\n' }
    ]
  });
  const review = buildSecurityReview({
    probes: completeProbes(), independence: failing, generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'failed');
  assert.ok(review.findings.some(finding => finding.code === 'independence_check_failed'));
});

test('a failing check fails the verdict even when the scan problems array is empty', () => {
  const green = greenScan();
  const tampered = {
    ...green,
    ok: true,
    problems: [],
    checks: green.checks.map(check => check.id === 'no_network_io'
      ? { ...check, ok: false, detail: 'the scan hid this failure' }
      : check)
  };
  const review = buildSecurityReview({
    probes: completeProbes(), independence: tampered, generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'failed');
  assert.ok(review.findings.some(finding => finding.code === 'independence_check_failed' &&
    finding.detail.startsWith('no_network_io:')));
  assert.ok(review.findings.some(finding => finding.code === 'independence_scan_inconsistent'));
  assert.equal(reviewExitCode(review), 1);
});

test('a scan that reports failed while every check is ok cannot certify', () => {
  const green = greenScan();
  const tampered = { ...green, ok: false, problems: [] };
  const review = buildSecurityReview({
    probes: completeProbes(), independence: tampered, generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'failed');
  assert.ok(review.findings.some(finding => finding.code === 'independence_scan_inconsistent'));
});

test('a blocked probe makes the review blocked, not passed', () => {
  const probes = completeProbes().filter(probe => probe.id !== 'synthetic.rollback-safety-0');
  probes.push(probeResult({
    id: 'synthetic.rollback-safety-0',
    category: 'rollback_safety',
    requirement: THREAT_CATEGORIES.find(item => item.id === 'rollback_safety').requirement,
    status: 'blocked',
    evidence: [{ kind: 'note', text: 'provider mock could not simulate the case' }]
  }));
  const review = buildSecurityReview({
    probes, independence: greenScan(), generatedAt: GENERATED
  });
  assert.equal(review.verdict, 'blocked');
  assert.ok(review.findings.some(finding => finding.code === 'probe_blocked'));
});

test('duplicate probe ids are refused', () => {
  const probes = completeProbes();
  probes.push(probes[0]);
  assert.throws(() => buildSecurityReview({
    probes, independence: greenScan(), generatedAt: GENERATED
  }), error => error.code === 'duplicate_probe');
});

test('a pass without an observed outcome is refused', () => {
  assert.throws(() => probeResult({
    id: 'synthetic.empty-pass',
    category: 'independent_review',
    requirement: 'A pass must carry an observed outcome',
    status: 'pass',
    evidence: [{ kind: 'note', text: 'looks reasonable' }]
  }), error => error.code === 'invalid_probe');
});

test('an evidence-free probe is refused', () => {
  assert.throws(() => validateProbeResult({
    id: 'synthetic.no-evidence',
    category: 'independent_review',
    requirement: 'Evidence is required for every executed probe',
    status: 'pass',
    evidence: []
  }), error => error.code === 'invalid_probe');
});

test('leaking evidence is refused before it reaches the record', () => {
  assert.throws(() => probeResult({
    id: 'synthetic.leak',
    category: 'independent_review',
    requirement: 'Evidence cannot carry contact or credential shapes',
    status: 'pass',
    evidence: [
      { kind: 'check', name: 'observed', ok: true },
      { kind: 'note', text: 'owner@example.com' }
    ]
  }), error => error.code === 'review_not_redacted');
});

test('evidence shapes are closed', () => {
  assert.deepEqual(validateEvidence({ kind: 'refusal', code: 'grant_scope_missing', at: 'run' }),
    { kind: 'refusal', code: 'grant_scope_missing', at: 'run' });
  assert.deepEqual(validateEvidence({ kind: 'count', name: 'provider.writes', value: 0 }),
    { kind: 'count', name: 'provider.writes', value: 0 });
  assert.throws(() => validateEvidence({ kind: 'refusal', code: 'BAD CODE', at: 'run' }),
    error => error.code === 'invalid_evidence');
  assert.throws(() => validateEvidence({ kind: 'count', name: 'writes', value: -1 }),
    error => error.code === 'invalid_evidence');
  assert.throws(() => validateEvidence({ kind: 'unknown' }),
    error => error.code === 'invalid_evidence');
});

test('redaction accepts contract vocabulary and refuses secrets, contacts, URLs and SHAs', () => {
  assert.equal(assertRedacted('grant_scope_missing'), 'grant_scope_missing');
  assert.equal(assertRedacted('needs_reauthorization'), 'needs_reauthorization');
  assert.equal(assertRedacted({ phase: 'pending_deployment', writes: 0 }).writes, 0);
  for (const value of [
    'owner@example.com',
    'https://api.example/path',
    'ghp_abcdefgh12345678',
    '-----BEGIN RSA PRIVATE KEY-----',
    'a'.repeat(40),
    'Bearer abcdefghijklmnop'
  ]) {
    assert.throws(() => assertRedacted(value), error => error.code === 'review_not_redacted',
      'accepted ' + value);
  }
});

test('the report renders the verdict, categories, independence and disclosure', () => {
  const review = buildSecurityReview({
    probes: completeProbes(), independence: greenScan(), generatedAt: GENERATED
  });
  const markdown = formatReview(review);
  assert.match(markdown, /Verdict: \*\*PASSED\*\*/);
  assert.match(markdown, /Wrong tenant or account/);
  assert.match(markdown, /Independence scan passed/);
  assert.match(markdown, /not independent customer acceptance/i);
  assert.match(markdown, /tests\/ws14-security\/run\.mjs/);

  const json = JSON.parse(reviewToJson(review));
  assert.equal(json.verdict, 'passed');
  assert.equal(json.probes.length, review.probes.length);
  assert.equal(json.independence.ok, true);
});

test('exit codes distinguish passed, failed and blocked', () => {
  assert.equal(reviewExitCode({ verdict: 'passed' }), 0);
  assert.equal(reviewExitCode({ verdict: 'failed' }), 1);
  assert.equal(reviewExitCode({ verdict: 'blocked' }), 2);
  assert.equal(reviewExitCode(null), 2);
});

test('the review refuses a malformed independence record', () => {
  assert.throws(() => buildSecurityReview({
    probes: completeProbes(),
    independence: { kind: 'wrong', checks: [] },
    generatedAt: GENERATED
  }), error => error.code === 'invalid_review' || error instanceof TypeError);
});

test('the full probe suite passes the independent review', async () => {
  const { results, independence } = await runProbes();
  const review = buildSecurityReview({
    probes: results, independence, generatedAt: new Date().toISOString()
  });
  assert.equal(review.verdict, 'passed', JSON.stringify(review.findings, null, 2));
  assert.equal(review.counts.probes, results.length);
  assert.ok(review.counts.probes >= 40);
  assertReviewPassed(review);
});

test('the CLI lists categories, scans the repository and formats a stored review', async () => {
  const list = spawnSync(process.execPath,
    ['onboarding/ws14-security/cli.mjs', '--list'], { encoding: 'utf8' });
  assert.equal(list.status, 0);
  assert.match(list.stdout, /wrong_tenant/);
  assert.match(list.stdout, /publication_sha/);
  assert.match(list.stdout, /categories: 11/);

  const scanned = spawnSync(process.execPath,
    ['onboarding/ws14-security/cli.mjs', '--scan'], { encoding: 'utf8' });
  assert.equal(scanned.status, 0, scanned.stderr);
  assert.match(scanned.stdout, /Independence scan: PASS/);

  const review = buildSecurityReview({
    probes: completeProbes(), independence: greenScan(), generatedAt: GENERATED
  });
  const path = join(tmpdir(), 'ws14-review-' + process.pid + '.json');
  await writeFile(path, reviewToJson(review), 'utf8');
  const reported = spawnSync(process.execPath,
    ['onboarding/ws14-security/cli.mjs', '--report', path], { encoding: 'utf8' });
  assert.equal(reported.status, 0, reported.stderr);
  assert.match(reported.stdout, /Verdict: \*\*PASSED\*\*/);
});

test('the CLI cannot certify a stored review whose scan hid a failing check', async () => {
  const green = greenScan();
  const tampered = {
    ...green,
    ok: true,
    problems: [],
    checks: green.checks.map(check => check.id === 'harness_independence'
      ? { ...check, ok: false, detail: 'a fixture import was hidden' }
      : check)
  };
  const review = buildSecurityReview({
    probes: completeProbes(), independence: tampered, generatedAt: GENERATED
  });
  const path = join(tmpdir(), 'ws14-review-tampered-' + process.pid + '.json');
  await writeFile(path, reviewToJson(review), 'utf8');
  const reported = spawnSync(process.execPath,
    ['onboarding/ws14-security/cli.mjs', '--report', path], { encoding: 'utf8' });
  assert.equal(reported.status, 1, reported.stdout + reported.stderr);
  assert.match(reported.stdout, /Verdict: \*\*FAILED\*\*/);
  assert.match(reported.stdout, /harness_independence/);
});
