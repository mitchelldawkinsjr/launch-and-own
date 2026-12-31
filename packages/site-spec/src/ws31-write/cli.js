#!/usr/bin/env node
// WS31 offline owner review handoff CLI (Node-only).
//
// Commands:
//   run [--summary] [--out <new-dir>] [--root <repo-root>]
//   verify --out <bundle-dir> [--expected-commit <sha>] [--expected-handoff-digest <digest>]
//   verify --handoff <handoff.json> [--expected-commit <sha>] [--expected-handoff-digest <digest>]
//   --help / -h
//
// No network, provider, publication, deployment, spend, pilot start, owner
// acceptance or release-matrix change is performed.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WS31_CLI_SCHEMA,
  WS31_CLI_VERSION,
  WS31_ERROR_CODES,
  WS31_RELEASE_MATRIX_PATH,
  WS31_VALIDATION_SCHEMA,
  WS31_VALIDATION_VERSION
} from './contract.js';
import { validateWs31Handoff } from './handoff.js';
import { formatWs31HandoffSummary, runWs31Handoff } from './runner.js';
import { verifyWs31Bundle } from './verify.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

const USAGE = [
  'Usage:',
  '  node packages/site-spec/src/ws31-write/cli.js run [--summary] [--out <new-directory>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws31-write/cli.js demo',
  '  node packages/site-spec/src/ws31-write/cli.js verify --out <bundle-directory> [--expected-commit <sha>] [--expected-handoff-digest <digest>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws31-write/cli.js verify --handoff <handoff.json> [--expected-commit <sha>] [--expected-handoff-digest <digest>] [--root <repo-root>]',
  '  node packages/site-spec/src/ws31-write/cli.js --help',
  '',
  'Offline owner review handoff only: no deployment, publication, provider call, pilot start,',
  'owner acceptance or distribution/release-matrix.json change is performed.'
].join('\n');

const VALUE_FLAGS = new Set([
  '--root',
  '--out',
  '--handoff',
  '--expected-commit',
  '--expected-handoff-digest'
]);
const BOOLEAN_FLAGS = new Set(['--summary', '--help', '-h']);

class CliUsageError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.isUsage = true;
  }
}

function parseArgs(argv) {
  const parsed = {
    command: null,
    summary: false,
    help: false,
    root: undefined,
    out: undefined,
    handoff: undefined,
    expectedCommit: undefined,
    expectedHandoffDigest: undefined
  };
  const tokens = [...argv];
  if (tokens.length > 0 && !tokens[0].startsWith('-')) parsed.command = tokens.shift();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (BOOLEAN_FLAGS.has(token)) {
      if (token === '--summary') parsed.summary = true;
      else parsed.help = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const value = tokens[index + 1];
      if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
        throw new CliUsageError(WS31_ERROR_CODES.invalidOptions, token + ' requires a value');
      }
      if (token === '--root') parsed.root = value;
      else if (token === '--out') parsed.out = value;
      else if (token === '--handoff') parsed.handoff = value;
      else if (token === '--expected-commit') parsed.expectedCommit = value;
      else if (token === '--expected-handoff-digest') parsed.expectedHandoffDigest = value;
      index += 1;
      continue;
    }
    throw new CliUsageError(WS31_ERROR_CODES.unknownOption, 'Unknown argument: ' + token.slice(0, 80));
  }
  if (parsed.help) return parsed;
  if (parsed.command === null) parsed.command = 'run';
  if (parsed.command === 'demo') {
    parsed.command = 'run';
    parsed.summary = true;
  }
  if (!['run', 'verify'].includes(parsed.command)) {
    throw new CliUsageError(WS31_ERROR_CODES.unknownOption, 'Unknown command: ' + parsed.command.slice(0, 80));
  }
  if (parsed.command === 'run' && (parsed.handoff !== undefined || parsed.expectedCommit !== undefined ||
    parsed.expectedHandoffDigest !== undefined)) {
    throw new CliUsageError(WS31_ERROR_CODES.unknownOption, 'run does not accept verify-only options');
  }
  if (parsed.command === 'verify' && parsed.summary) {
    throw new CliUsageError(WS31_ERROR_CODES.unknownOption, 'verify does not accept --summary');
  }
  if (parsed.command === 'verify' && parsed.out === undefined && parsed.handoff === undefined) {
    throw new CliUsageError(WS31_ERROR_CODES.invalidOptions, 'verify requires --out <bundle-directory> or --handoff <handoff.json>');
  }
  if (parsed.command === 'verify' && parsed.out !== undefined && parsed.handoff !== undefined) {
    throw new CliUsageError(WS31_ERROR_CODES.invalidOptions, 'verify accepts either --out or --handoff, not both');
  }
  return parsed;
}

async function assertNewOutputDirectory(outputDirectory) {
  const target = resolve(outputDirectory);
  try {
    await lstat(target);
    const error = new Error('Output directory already exists; choose a new path');
    error.code = WS31_ERROR_CODES.outputExists;
    throw error;
  } catch (error) {
    if (error && error.code === WS31_ERROR_CODES.outputExists) throw error;
    if (error && error.code !== 'ENOENT') throw error;
  }
  try {
    const parent = await stat(dirname(target));
    if (!parent.isDirectory()) {
      const error = new Error('Output parent is not a directory');
      error.code = WS31_ERROR_CODES.outputParentMissing;
      throw error;
    }
  } catch (error) {
    if (error && error.code === WS31_ERROR_CODES.outputParentMissing) throw error;
    const wrapped = new Error('Output parent directory does not exist');
    wrapped.code = WS31_ERROR_CODES.outputParentMissing;
    throw wrapped;
  }
}

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function verifySingleHandoffFile(parsed) {
  const root = parsed.root ? resolve(parsed.root) : ROOT;
  const errors = [];
  let handoff;
  try {
    handoff = JSON.parse(await readFile(resolve(parsed.handoff), 'utf8'));
  } catch {
    return {
      schema: WS31_VALIDATION_SCHEMA,
      version: WS31_VALIDATION_VERSION,
      ok: false,
      bundleVerified: false,
      manifestVerified: false,
      handoffDigest: null,
      exactCommit: null,
      errors: [{ code: WS31_ERROR_CODES.bundleFileMissing, path: 'handoff', message: 'Could not read handoff JSON file' }],
      formattedErrors: ['handoff: ' + WS31_ERROR_CODES.bundleFileMissing + ' - Could not read handoff JSON file'],
      approvalRecorded: false,
      ownerAcceptanceRecorded: false,
      productionReady: false
    };
  }
  let expectedCommit = parsed.expectedCommit;
  let expectedMatrixSha256;
  try {
    const matrixBytes = await readFile(join(root, WS31_RELEASE_MATRIX_PATH));
    expectedMatrixSha256 = sha256Bytes(matrixBytes);
  } catch {
    errors.push({ code: 'matrix_unavailable', path: 'root', message: 'Could not read release matrix for digest verification' });
  }
  if (!expectedCommit) {
    try {
      expectedCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      }).trim();
    } catch {
      errors.push({ code: WS31_ERROR_CODES.gitCommitUnavailable, path: 'root', message: 'Could not resolve Git HEAD' });
    }
  }
  const validation = validateWs31Handoff(handoff, {
    expectedCommit,
    expectedMatrixSha256,
    expectedHandoffDigest: parsed.expectedHandoffDigest
  });
  for (const entry of validation.errors) errors.push(entry);
  const formattedErrors = errors.map(entry =>
    (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message);
  return {
    schema: WS31_VALIDATION_SCHEMA,
    version: WS31_VALIDATION_VERSION,
    ok: errors.length === 0,
    bundleVerified: false,
    manifestVerified: false,
    handoffDigest: handoff.handoffDigest ?? null,
    exactCommit: handoff.exactCommit ?? null,
    expectedCommit: expectedCommit ?? null,
    expectedMatrixSha256: expectedMatrixSha256 ?? null,
    approvalRecorded: false,
    ownerAcceptanceRecorded: false,
    productionReady: false,
    errors,
    formattedErrors
  };
}

export async function runCli(argv = process.argv.slice(2), io = {
  stdout: process.stdout,
  stderr: process.stderr
}) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    const payload = {
      schema: WS31_CLI_SCHEMA,
      version: WS31_CLI_VERSION,
      ok: false,
      error: {
        code: error?.code ?? WS31_ERROR_CODES.invalidOptions,
        message: error?.message ?? 'Invalid arguments'
      }
    };
    io.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    return 1;
  }
  if (parsed.help) {
    io.stdout.write(USAGE + '\n');
    return 0;
  }
  try {
    if (parsed.command === 'verify') {
      const result = parsed.out !== undefined
        ? await verifyWs31Bundle({
          directory: parsed.out,
          root: parsed.root,
          expectedCommit: parsed.expectedCommit,
          expectedHandoffDigest: parsed.expectedHandoffDigest
        })
        : await verifySingleHandoffFile(parsed);
      io.stdout.write(JSON.stringify(result, null, 2) + '\n');
      return result.ok ? 0 : 1;
    }

    if (parsed.out !== undefined) {
      await assertNewOutputDirectory(parsed.out);
    }
    const handoff = await runWs31Handoff({
      root: parsed.root,
      outputDirectory: parsed.out
    });
    if (parsed.summary) {
      io.stdout.write(formatWs31HandoffSummary(handoff, {
        outputDirectory: parsed.out
      }) + '\n');
    } else {
      io.stdout.write(JSON.stringify(handoff, null, 2) + '\n');
    }
    return handoff.ok ? 0 : 1;
  } catch (error) {
    const payload = {
      schema: WS31_CLI_SCHEMA,
      version: WS31_CLI_VERSION,
      ok: false,
      error: {
        code: typeof error?.code === 'string' ? error.code : WS31_ERROR_CODES.unexpectedError,
        message: typeof error?.message === 'string' ? error.message.slice(0, 200) : 'WS31 owner review handoff failed'
      }
    };
    io.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    return 1;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCli().then(code => {
    process.exitCode = code;
  });
}
