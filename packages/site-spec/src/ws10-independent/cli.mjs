#!/usr/bin/env node
// WS10 CLI adapter (Node-only, M2 hub #313, work thread #336).
// Commands: review, checks, proof, verify-proof, verify-acceptance, catalog.
// Offline except for executing the reviewed repository commands when explicitly
// requested; writes only to a new --out path and never records owner approval.

import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS10_ACCEPTANCE_NOTICE,
  WS10_CLI_SCHEMA,
  WS10_CLI_VERSION,
  WS10_OWNER_ACCEPTANCE_CONTRACT,
  WS10_REQUIRED_CHECK_COMMANDS,
  buildIntegrationProof,
  buildOwnerAcceptanceRequirements,
  buildReviewReport,
  buildWs10Catalog,
  validateIntegrationProof,
  verifyOwnerAcceptance
} from './index.mjs';
import {
  collectRepositorySnapshot,
  requireCleanCommit,
  proofInputsFromSnapshot
} from './repository.mjs';
import {
  runRequiredChecks,
  summarizeCheckRun
} from './run-checks.mjs';

export const WS10_CLI_COMMANDS = Object.freeze([
  'review',
  'checks',
  'proof',
  'verify-proof',
  'verify-acceptance',
  'catalog'
]);

export const WS10_CLI_USAGE = Object.freeze({
  review: 'node packages/site-spec/src/ws10-independent/cli.mjs review [--commit <40-hex>] [--checks-file <file>] [--require-checks]',
  checks: 'node packages/site-spec/src/ws10-independent/cli.mjs checks [--no-optional] [--out <new-file>]',
  proof: 'node packages/site-spec/src/ws10-independent/cli.mjs proof [--commit <40-hex>] [--checks-file <file>] [--out <new-file>]',
  'verify-proof': 'node packages/site-spec/src/ws10-independent/cli.mjs verify-proof --proof <file> [--commit <40-hex>] [--digest <64-hex>]',
  'verify-acceptance': 'node packages/site-spec/src/ws10-independent/cli.mjs verify-acceptance --proof <file> --acceptance <file> [--commit <40-hex>] [--digest <64-hex>]',
  catalog: 'node packages/site-spec/src/ws10-independent/cli.mjs catalog'
});

export class Ws10CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'Ws10CliError';
    this.showUsage = showUsage;
    this.command = command;
  }
}

function parseOptions(command, args, { valueFlags = [], booleanFlags = [] } = {}) {
  const result = { help: false };
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set([...booleanFlags, '--help', '-h']);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) throw new Ws10CliError('Unexpected argument: ' + raw, { showUsage: true, command });
    let flag = raw;
    let value;
    if (raw.includes('=')) {
      const split = raw.indexOf('=');
      flag = raw.slice(0, split);
      value = raw.slice(split + 1);
      if (value.length === 0) throw new Ws10CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (booleanSet.has(flag)) {
      if (flag === '--help' || flag === '-h') result.help = true;
      else result[flag.slice(2)] = true;
      continue;
    }
    if (!valueSet.has(flag)) throw new Ws10CliError('Unknown option: ' + flag, { showUsage: true, command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new Ws10CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws10CliError('Duplicate flag: ' + flag, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readJsonFile(filePath, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws10CliError('A ' + label + ' path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws10CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws10CliError('Cannot read ' + label + ' file');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws10CliError('Invalid JSON in ' + label + ' file');
  }
}

async function writeNewJson(filePath, value, label = 'output') {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws10CliError('An --out path is required', { showUsage: true });
  }
  const target = resolve(filePath);
  try {
    await writeFile(target, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new Ws10CliError('Refusing to overwrite existing ' + label + ' file: ' + target);
    throw error;
  }
  return target;
}

function reviewSnapshot(snapshot, checkEvidence, requireCheckEvidence) {
  return buildReviewReport({
    snapshot,
    proofInputs: proofInputsFromSnapshot(snapshot),
    checkEvidence,
    requireCheckEvidence
  });
}

async function reviewCommand(args) {
  const parsed = parseOptions('review', args, {
    valueFlags: ['--commit', '--checks-file'],
    booleanFlags: ['--require-checks']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS10_CLI_USAGE.review + '\n' };
  const snapshot = collectRepositorySnapshot({ ...(parsed.commit ? { commit: parsed.commit } : {}) });
  let checkEvidence = null;
  if (parsed['checks-file']) checkEvidence = await readJsonFile(parsed['checks-file'], 'check evidence');
  const requireCheckEvidence = Boolean(parsed['require-checks'] || parsed['checks-file']);
  const report = reviewSnapshot(snapshot, checkEvidence, requireCheckEvidence);
  return {
    exitCode: report.ok ? 0 : 1,
    output: {
      schema: WS10_CLI_SCHEMA,
      version: WS10_CLI_VERSION,
      command: 'review',
      ok: report.ok,
      commit: snapshot.commit,
      summary: report.summary,
      failedChecks: report.summary.failedCheckIds,
      ownerAcceptance: {
        required: true,
        status: 'pending-owner-acceptance',
        contract: WS10_OWNER_ACCEPTANCE_CONTRACT,
        notice: WS10_ACCEPTANCE_NOTICE
      },
      report
    }
  };
}

async function checksCommand(args) {
  const parsed = parseOptions('checks', args, {
    valueFlags: ['--out'],
    booleanFlags: ['--no-optional']
  });
  if (parsed.help) {
    return {
      exitCode: 0,
      text: [
        'Usage: ' + WS10_CLI_USAGE.checks,
        'Commands:',
        ...WS10_REQUIRED_CHECK_COMMANDS.map(entry =>
          '  ' + (entry.required ? '[required] ' : '[optional] ') + entry.id + ': ' + entry.command
        )
      ].join('\n') + '\n'
    };
  }
  const evidence = runRequiredChecks({ includeOptional: !parsed['no-optional'] });
  const summary = summarizeCheckRun(evidence);
  let outputPath = null;
  if (parsed.out) outputPath = await writeNewJson(parsed.out, evidence, 'check evidence');
  return {
    exitCode: evidence.ok ? 0 : 1,
    output: {
      schema: WS10_CLI_SCHEMA,
      version: WS10_CLI_VERSION,
      command: 'checks',
      ok: evidence.ok,
      outputPath,
      summary,
      evidence
    }
  };
}

async function proofCommand(args) {
  const parsed = parseOptions('proof', args, {
    valueFlags: ['--commit', '--checks-file', '--out']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS10_CLI_USAGE.proof + '\n' };
  const snapshot = collectRepositorySnapshot({ ...(parsed.commit ? { commit: parsed.commit } : {}) });
  if (!snapshot.commit) throw new Error('Proof requires a clean Git checkout');
  const checkEvidence = parsed['checks-file']
    ? await readJsonFile(parsed['checks-file'], 'check evidence')
    : runRequiredChecks({});
  const report = reviewSnapshot(snapshot, checkEvidence, true);
  if (!report.ok || !snapshot.commit) {
    return {
      exitCode: 1,
      output: {
        schema: WS10_CLI_SCHEMA,
        version: WS10_CLI_VERSION,
        command: 'proof',
        ok: false,
        commit: snapshot.commit,
        summary: report.summary,
        failedChecks: report.summary.failedCheckIds
      }
    };
  }
  let proof;
  try {
    proof = buildIntegrationProof({ commit: snapshot.commit, report });
  } catch (error) {
    return {
      exitCode: 1,
      output: {
        schema: WS10_CLI_SCHEMA,
        version: WS10_CLI_VERSION,
        command: 'proof',
        ok: false,
        commit: snapshot.commit,
        code: error.code || 'proof_failed',
        message: error.message,
        errors: error.errors ?? []
      }
    };
  }
  requireCleanCommit(snapshot.root, snapshot.commit);
  let outputPath = null;
  if (parsed.out) outputPath = await writeNewJson(parsed.out, proof, 'proof');
  return {
    exitCode: 0,
    output: {
      schema: WS10_CLI_SCHEMA,
      version: WS10_CLI_VERSION,
      command: 'proof',
      ok: true,
      commit: snapshot.commit,
      proofDigest: proof.proofDigest,
      outputPath,
      ownerAcceptance: buildOwnerAcceptanceRequirements(proof),
      proof
    }
  };
}

async function verifyProofCommand(args) {
  const parsed = parseOptions('verify-proof', args, {
    valueFlags: ['--proof', '--commit', '--digest']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS10_CLI_USAGE['verify-proof'] + '\n' };
  if (!parsed.proof) throw new Ws10CliError('A --proof path is required', { showUsage: true, command: 'verify-proof' });
  const proof = await readJsonFile(parsed.proof, 'proof');
  const validation = validateIntegrationProof(proof, {
    expectedCommit: parsed.commit ?? null,
    expectedProofDigest: parsed.digest ?? null
  });
  return {
    exitCode: validation.ok ? 0 : 1,
    output: {
      schema: WS10_CLI_SCHEMA,
      version: WS10_CLI_VERSION,
      command: 'verify-proof',
      ...validation
    }
  };
}

async function verifyAcceptanceCommand(args) {
  const parsed = parseOptions('verify-acceptance', args, {
    valueFlags: ['--proof', '--acceptance', '--commit', '--digest']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS10_CLI_USAGE['verify-acceptance'] + '\n' };
  if (!parsed.proof) throw new Ws10CliError('A --proof path is required', { showUsage: true, command: 'verify-acceptance' });
  if (!parsed.acceptance) throw new Ws10CliError('An --acceptance path is required', { showUsage: true, command: 'verify-acceptance' });
  const proof = await readJsonFile(parsed.proof, 'proof');
  const record = await readJsonFile(parsed.acceptance, 'owner acceptance');
  const verified = verifyOwnerAcceptance(record, {
    proof,
    expectedCommit: parsed.commit ?? null,
    expectedProofDigest: parsed.digest ?? null
  });
  return {
    exitCode: verified.ok ? 0 : 1,
    output: {
      schema: WS10_CLI_SCHEMA,
      version: WS10_CLI_VERSION,
      command: 'verify-acceptance',
      ...verified
    }
  };
}

function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, {});
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS10_CLI_USAGE.catalog + '\n' };
  return {
    exitCode: 0,
    output: {
      schema: WS10_CLI_SCHEMA,
      version: WS10_CLI_VERSION,
      command: 'catalog',
      ok: true,
      catalog: buildWs10Catalog()
    }
  };
}

const HANDLERS = Object.freeze({
  review: reviewCommand,
  checks: checksCommand,
  proof: proofCommand,
  'verify-proof': verifyProofCommand,
  'verify-acceptance': verifyAcceptanceCommand,
  catalog: args => Promise.resolve(catalogCommand(args))
});

function usageFor(command) {
  if (command && Object.hasOwn(WS10_CLI_USAGE, command)) return 'Usage: ' + WS10_CLI_USAGE[command];
  return [
    'Usage: node packages/site-spec/src/ws10-independent/cli.mjs <command> [options]',
    '',
    ...WS10_CLI_COMMANDS.map(commandId =>
      '  ' + commandId.padEnd(17) + ' ' + WS10_CLI_USAGE[commandId].replace(/^node \S+ \S+ /, '')
    ),
    '',
    'review and catalog are offline; checks executes the reviewed repository commands; proof binds results to --commit.'
  ].join('\n');
}

export async function runCli(argv = process.argv.slice(2), io = {
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text)
}) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    io.stdout(usageFor(null) + '\n');
    return args.length === 0 ? 2 : 0;
  }
  const command = args[0];
  if (!WS10_CLI_COMMANDS.includes(command)) {
    io.stderr('WS10 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof Ws10CliError) {
      io.stderr('WS10 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    io.stderr('WS10 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    return 1;
  }
}

function isDirectRun() {
  return Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
}

if (isDirectRun()) {
  runCli(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  }).catch(error => {
    process.stderr.write('WS10 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}
