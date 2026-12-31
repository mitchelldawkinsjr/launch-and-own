#!/usr/bin/env node
// WS29 offline integration QA CLI (Node-only). Runs the full integration QA
// harness and prints a deterministic JSON report (or a short human summary with
// --summary / demo). Exits 0 only when every group and negative case passes.
// No network, provider, publication, deployment or owner-acceptance action.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS29_CLI_SCHEMA,
  WS29_CLI_VERSION,
  WS29_ERROR_CODES
} from './contract.js';
import { formatWs29ReportSummary, runWs29Integration } from './runner.js';

const USAGE = [
  'Usage:',
  '  node packages/site-spec/src/ws29-integration/cli.js run [--summary] [--root <repo-root>] [--keep]',
  '  node packages/site-spec/src/ws29-integration/cli.js demo',
  '  node packages/site-spec/src/ws29-integration/cli.js --help',
  '',
  'Offline integration QA only: no deployment, publication, provider call or form send.'
].join('\n');

const VALUE_FLAGS = new Set(['--root']);
const BOOLEAN_FLAGS = new Set(['--summary', '--keep', '--help', '-h']);

class CliUsageError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  if (argv.length === 0) return { command: 'run', summary: false, keep: false, help: false };
  const parsed = { command: null, summary: false, keep: false, help: false };
  const tokens = [...argv];
  if (!tokens[0].startsWith('-')) parsed.command = tokens.shift();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--help' || token === '-h') {
      parsed.help = true;
      continue;
    }
    if (token === '--summary') {
      parsed.summary = true;
      continue;
    }
    if (token === '--keep') {
      parsed.keep = true;
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const value = tokens[index + 1];
      if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) {
        throw new CliUsageError(WS29_ERROR_CODES.invalidOptions, token + ' requires a value');
      }
      parsed.root = value;
      index += 1;
      continue;
    }
    throw new CliUsageError(WS29_ERROR_CODES.unknownOption, 'Unknown argument: ' + token.slice(0, 80));
  }
  if (parsed.command === null) parsed.command = 'run';
  if (parsed.command === 'demo') {
    parsed.command = 'run';
    parsed.summary = true;
  }
  if (parsed.command !== 'run') {
    throw new CliUsageError(WS29_ERROR_CODES.unknownOption, 'Unknown command: ' + parsed.command.slice(0, 80));
  }
  return parsed;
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
      schema: WS29_CLI_SCHEMA,
      version: WS29_CLI_VERSION,
      ok: false,
      error: {
        code: error?.code ?? WS29_ERROR_CODES.invalidOptions,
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
    const report = await runWs29Integration({
      root: parsed.root,
      keep: parsed.keep
    });
    if (parsed.summary) {
      io.stdout.write(formatWs29ReportSummary(report) + '\n');
    } else {
      io.stdout.write(JSON.stringify(report, null, 2) + '\n');
    }
    return report.ok ? 0 : 1;
  } catch (error) {
    const payload = {
      schema: WS29_CLI_SCHEMA,
      version: WS29_CLI_VERSION,
      ok: false,
      error: {
        code: typeof error?.code === 'string' ? error.code : WS29_ERROR_CODES.unexpectedError,
        message: typeof error?.message === 'string' ? error.message.slice(0, 200) : 'WS29 integration QA failed'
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
