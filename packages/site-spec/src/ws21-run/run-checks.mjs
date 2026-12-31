#!/usr/bin/env node
// WS21 existing/new CI suite recorder (Node-only adapter, M4 hub #313).
//
// Runs the applicable repository CI checks against the live tree, captures
// status/exit code/output tails and records them with the measured catalog
// revision. This is evidence of a local run; CI remains authoritative.

import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS21_CI_SCHEMA,
  WS21_CI_VERSION,
  WS21_LIMITS,
  WS21_NOTICE
} from './contract.mjs';
import { buildWs21Matrix } from './matrix.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../../..');
const DEFAULT_OUT = join(ROOT, 'packages/site-spec/test/ws21-run/evidence/ci-report.json');

export const WS21_CI_COMMANDS = Object.freeze([
  Object.freeze({
    id: 'ws18-ws20-suite',
    command: 'node --test packages/site-spec/test/ws18-industry/*.test.mjs packages/site-spec/test/ws19-multi/*.test.mjs packages/site-spec/test/ws20-local/*.test.mjs',
    purpose: 'Existing module/route/asset/negative-schema suites for WS18-WS20'
  }),
  Object.freeze({
    id: 'ws21-suite',
    command: 'node --test packages/site-spec/test/ws21-run/*.test.mjs',
    purpose: 'WS21 matrix, evidence, visual-review and CLI tests'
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
      console.log('Usage: node packages/site-spec/src/ws21-run/run-checks.mjs [--out <file>]');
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

export function runCiCommands({ commands = WS21_CI_COMMANDS, cwd = ROOT } = {}) {
  const results = [];
  for (const entry of commands) {
    const startedAt = Date.now();
    const completed = spawnSync(entry.command, {
      cwd,
      shell: true,
      encoding: 'utf8',
      env: { ...process.env, WS21_CI_RECORDING: '1' },
      maxBuffer: 32 * 1024 * 1024
    });
    const durationMs = Date.now() - startedAt;
    // The report is committed: keep local checkout and home paths out of it.
    const scrub = text => String(text ?? '').replaceAll(cwd, '.').replaceAll(homedir(), '~');
    const stdout = scrub(completed.stdout);
    const stderr = scrub(completed.stderr);
    const summaryLines = (stdout + '\n' + stderr)
      .split('\n')
      .filter(line => /^(# (tests|pass|fail|cancelled|skipped|todo)|not ok|ok \d+)/.test(line.trim()))
      .slice(-12);
    results.push({
      id: entry.id,
      command: entry.command,
      purpose: entry.purpose,
      exitCode: typeof completed.status === 'number' ? completed.status : 1,
      signal: completed.signal ?? null,
      ok: completed.status === 0,
      durationMs,
      summaryLines,
      stdoutTail: truncate(stdout, WS21_LIMITS.maxCommandOutputChars),
      stderrTail: truncate(stderr, WS21_LIMITS.maxCommandOutputChars)
    });
  }
  return results;
}

async function main(argv = process.argv.slice(2)) {
  const { out } = parseArgs(argv);
  const matrix = buildWs21Matrix();
  if (!matrix.ok) {
    console.error('WS21 matrix failed before CI recording: ' + matrix.problems.join(', '));
    process.exitCode = 1;
    return;
  }
  const commands = runCiCommands();
  const ok = commands.every(entry => entry.ok);
  const report = {
    schema: WS21_CI_SCHEMA,
    version: WS21_CI_VERSION,
    ok,
    notice: WS21_NOTICE + ' Local CI recording does not replace hosted CI.',
    catalogRevision: matrix.catalogRevision,
    matrixDigest: matrix.matrixDigest,
    commands
  };
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    ok,
    out,
    matrixDigest: matrix.matrixDigest,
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

export { main };
