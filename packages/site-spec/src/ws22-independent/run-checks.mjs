#!/usr/bin/env node
// WS22 applicable CI suite recorder (Node-only adapter, M4 hub #313).
//
// Runs the live sibling suites, WS22 suite, package suite, root CI command and
// repository gates against the current tree, capturing exact commands, exit
// codes, durations and scrubbed output tails with the measured catalog revision
// and evidence digests. A local run is evidence only; hosted CI remains
// authoritative.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS22_CI_SCHEMA,
  WS22_CI_VERSION,
  WS22_LIMITS,
  WS22_NOTICE
} from './contract.mjs';
import { buildWs22Review } from './index.mjs';
import { collectWs22Snapshot, readWs22Evidence } from './cli.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const DEFAULT_OUT = join(ROOT, 'packages/site-spec/test/ws22-independent/evidence/ci-report.json');

export const WS22_CI_COMMANDS = Object.freeze([
  Object.freeze({
    id: 'ws17-ws21-suite',
    command: 'node --test packages/site-spec/test/ws17-registry/*.test.mjs packages/site-spec/test/ws18-industry/*.test.mjs packages/site-spec/test/ws19-multi/*.test.mjs packages/site-spec/test/ws20-local/*.test.mjs packages/site-spec/test/ws21-run/*.test.mjs',
    purpose: 'Live registry, industry, multi-page, local catalog/preview and QA suites'
  }),
  Object.freeze({
    id: 'ws10-independent-suite',
    command: 'node --test packages/site-spec/test/ws10-independent/*.test.mjs',
    purpose: 'Existing WS10 independent review, license, purity and boundary suite'
  }),
  Object.freeze({
    id: 'ws22-suite',
    command: 'node --test packages/site-spec/test/ws22-independent/*.test.mjs',
    purpose: 'WS22 integration review, performance evidence, determinism and handoff tests'
  }),
  Object.freeze({
    id: 'site-spec-start',
    command: 'npm --prefix packages/site-spec start',
    purpose: 'Site-spec package readiness entry used by the site-spec CI job'
  }),
  Object.freeze({
    id: 'site-spec-test',
    command: 'npm --prefix packages/site-spec test',
    purpose: 'Full site-spec package suite (all M1-M4 slices) used by the site-spec CI job'
  }),
  Object.freeze({
    id: 'root-test',
    command: 'npm test',
    purpose: 'Root repository suite used by the product-checks CI job'
  }),
  Object.freeze({
    id: 'qa-distribution',
    command: 'npm run qa:distribution',
    purpose: 'Distribution release gate used by the product-checks CI job'
  }),
  Object.freeze({
    id: 'preflight-onboarding',
    command: 'npm run preflight:onboarding',
    purpose: 'Onboarding config preflight used by the product-checks CI job'
  }),
  Object.freeze({
    id: 'worker-syntax',
    command: 'node --check onboarding/worker.mjs',
    purpose: 'Worker syntax check used by the product-checks CI job'
  })
]);

function parseArgs(argv) {
  let out = DEFAULT_OUT;
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--out') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Missing value for --out');
      out = resolve(value);
      index += 1;
      continue;
    }
    if (raw === '--help' || raw === '-h') {
      console.log('Usage: node packages/site-spec/src/ws22-independent/run-checks.mjs [--out <file>]');
      process.exit(0);
    }
    throw new Error('Unknown argument: ' + raw);
  }
  return { out };
}

function truncate(text, maxChars) {
  if (typeof text !== 'string') return '';
  return text.length <= maxChars ? text : text.slice(text.length - maxChars);
}

export function runWs22CiCommands({ commands = WS22_CI_COMMANDS, cwd = ROOT } = {}) {
  const results = [];
  for (const entry of commands) {
    const startedAt = Date.now();
    const completed = spawnSync(entry.command, {
      cwd,
      shell: true,
      encoding: 'utf8',
      env: { ...process.env, WS22_CI_RECORDING: '1' },
      maxBuffer: 32 * 1024 * 1024
    });
    const durationMs = Date.now() - startedAt;
    const scrub = text => String(text ?? '').replaceAll(cwd, '.').replaceAll(homedir(), '~');
    const stdout = scrub(completed.stdout);
    const stderr = scrub(completed.stderr);
    const summaryLines = (stdout + '\n' + stderr)
      .split('\n')
      .filter(line => /^(# (tests|pass|fail|cancelled|skipped|todo)|not ok|ok \d+)/.test(line.trim()))
      .slice(-14);
    results.push({
      id: entry.id,
      command: entry.command,
      purpose: entry.purpose,
      exitCode: typeof completed.status === 'number' ? completed.status : 1,
      signal: completed.signal ?? null,
      ok: completed.status === 0,
      durationMs,
      summaryLines,
      stdoutTail: truncate(stdout, WS22_LIMITS.maxCommandOutputChars),
      stderrTail: truncate(stderr, WS22_LIMITS.maxCommandOutputChars)
    });
  }
  return results;
}

export async function main(argv = process.argv.slice(2)) {
  const { out } = parseArgs(argv);
  const snapshot = collectWs22Snapshot();
  const evidence = readWs22Evidence();
  const review = buildWs22Review({ snapshot, performanceReport: evidence.performanceReport });
  if (!review.performance.validationOk) {
    console.error('WS22 performance evidence is invalid before CI recording');
    process.exitCode = 1;
    return;
  }
  const commands = runWs22CiCommands();
  const ok = commands.every(entry => entry.ok);
  const report = {
    schema: WS22_CI_SCHEMA,
    version: WS22_CI_VERSION,
    ok,
    notice: WS22_NOTICE + ' Local CI recording does not replace hosted CI.',
    catalogRevision: review.catalogRevision,
    matrixDigest: review.matrixDigest,
    performanceDigest: review.performance.performanceDigest,
    reviewDigest: review.reviewDigest,
    commands
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    ok,
    out,
    matrixDigest: report.matrixDigest,
    performanceDigest: report.performanceDigest,
    reviewDigest: report.reviewDigest,
    commands: commands.map(entry => ({ id: entry.id, ok: entry.ok, exitCode: entry.exitCode, durationMs: entry.durationMs }))
  }, null, 2));
  process.exitCode = ok ? 0 : 1;
}

if (import.meta.url === new URL('file://' + process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.stack ?? String(error));
    process.exit(1);
  });
}
