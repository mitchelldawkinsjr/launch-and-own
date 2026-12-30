// WS10 Node-only required check runner (M2 hub #313, work thread #336).
//
// Executes the reviewed repository commands and records secret-free digest
// evidence. Never injects shell, never writes to the repository, never calls a
// network provider. Tests may supply an injected runner or safe custom command
// definitions to exercise the adapter without re-running the full suite.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  WS10_REQUIRED_CHECK_COMMANDS
} from './contract.mjs';
import { buildCheckEvidence } from './checks.mjs';
import { REPOSITORY_ROOT, requireCleanCommit } from './repository.mjs';

function digest(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  return Buffer.alloc(0);
}

export function executeDefinition(definition, {
  root = REPOSITORY_ROOT,
  timeoutMs = 600000,
  maxBuffer = 64 * 1024 * 1024,
  env = process.env
} = {}) {
  if (!definition || !Array.isArray(definition.argv) || definition.argv.length === 0) {
    throw new TypeError('A check definition with argv is required');
  }
  const [command, ...args] = definition.argv;
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: null,
    env,
    maxBuffer,
    timeout: timeoutMs
  });
  const stdout = toBuffer(result.stdout);
  const stderr = toBuffer(result.stderr);
  const stdoutSha256 = digest(stdout);
  const stderrSha256 = digest(stderr);
  const stderrText = stderr.toString('utf8');
  const missingPlaywright = definition.id === 'ws9-browser-evidence-live' &&
    (stderrText.includes("Cannot find package 'playwright'") ||
      stderrText.includes('ERR_MODULE_NOT_FOUND') ||
      /Playwright.*not installed/i.test(stderrText) ||
      (result.error && result.error.code === 'ENOENT'));
  let status = 'passed';
  let reason = null;
  let exitCode = Number.isInteger(result.status) ? result.status : null;
  if (missingPlaywright) {
    status = 'skipped';
    reason = 'Playwright devDependencies or Chromium are not installed';
  } else if (result.error) {
    status = 'failed';
    reason = result.error.code === 'ETIMEDOUT'
      ? 'Command timed out'
      : 'Command failed to start: ' + (result.error.code || 'spawn_error');
    exitCode = null;
  } else if (result.status !== 0) {
    status = 'failed';
    reason = 'Command exited with code ' + String(result.status);
  }
  return {
    id: definition.id,
    status,
    exitCode,
    stdoutSha256,
    stdoutBytes: stdout.byteLength,
    stderrSha256,
    stderrBytes: stderr.byteLength,
    reason
  };
}

export function runRequiredChecks({
  root = REPOSITORY_ROOT,
  definitions = WS10_REQUIRED_CHECK_COMMANDS,
  runner = executeDefinition,
  includeOptional = true
} = {}) {
  const commit = requireCleanCommit(root);
  const selected = definitions.filter(definition => includeOptional || definition.required);
  const results = selected.map(definition => {
    requireCleanCommit(root, commit);
    const result = runner(definition, { root });
    if (!result || result.id !== definition.id) {
      throw new TypeError('Runner result id must match definition id: ' + definition.id);
    }
    return {
      id: definition.id,
      status: result.status,
      exitCode: result.exitCode,
      stdoutSha256: result.stdoutSha256,
      stdoutBytes: result.stdoutBytes,
      stderrSha256: result.stderrSha256,
      stderrBytes: result.stderrBytes,
      reason: result.reason ?? null
    };
  });
  requireCleanCommit(root, commit);
  return buildCheckEvidence(results, commit);
}

export function summarizeCheckRun(evidence) {
  return {
    ok: Boolean(evidence?.ok),
    passed: evidence?.checks?.filter(entry => entry.status === 'passed').length ?? 0,
    failed: evidence?.checks?.filter(entry => entry.status === 'failed').length ?? 0,
    skipped: evidence?.checks?.filter(entry => entry.status === 'skipped').length ?? 0,
    checks: (evidence?.checks ?? []).map(entry => ({
      id: entry.id,
      command: entry.command,
      status: entry.status,
      exitCode: entry.exitCode,
      reason: entry.reason
    }))
  };
}
