#!/usr/bin/env node
// WS11 confirmation CLI (Node-only, hub #313).
// Commands: catalog, baseline, conventions, plan, verify-plan, verify-approval.
// Offline only; writes only to a new --out path and never records owner
// approval itself.

import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS11_CLI_SCHEMA,
  WS11_CLI_VERSION,
  WS11_OWNER_APPROVAL_CONTRACT,
  buildM2BaselineReport,
  buildOwnerApprovalRequirements,
  buildScopedPlan,
  buildWs11Catalog,
  collectM2ConventionObservations,
  computeBaselineDigest,
  confirmM2Conventions,
  validateScopedPlan,
  verifyOwnerApproval
} from './index.mjs';
import {
  collectRepositoryEvidence
} from './repository.mjs';

export const WS11_CLI_COMMANDS = Object.freeze([
  'catalog',
  'baseline',
  'conventions',
  'plan',
  'verify-plan',
  'verify-approval'
]);

export const WS11_CLI_USAGE = Object.freeze({
  catalog: 'node packages/site-spec/src/ws11-confirm/cli.mjs catalog',
  baseline: 'node packages/site-spec/src/ws11-confirm/cli.mjs baseline',
  conventions: 'node packages/site-spec/src/ws11-confirm/cli.mjs conventions',
  plan: 'node packages/site-spec/src/ws11-confirm/cli.mjs plan [--out <new-file>] [--m2 <file>]',
  'verify-plan': 'node packages/site-spec/src/ws11-confirm/cli.mjs verify-plan --plan <file> [--digest <64-hex>]',
  'verify-approval': 'node packages/site-spec/src/ws11-confirm/cli.mjs verify-approval --plan <file> --approval <file> [--digest <64-hex>] --m2 <file>'
});

export class Ws11CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'Ws11CliError';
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
    if (!raw.startsWith('-')) throw new Ws11CliError('Unexpected argument: ' + raw, { showUsage: true, command });
    let flag = raw;
    let value;
    if (raw.includes('=')) {
      const split = raw.indexOf('=');
      flag = raw.slice(0, split);
      value = raw.slice(split + 1);
      if (value.length === 0) throw new Ws11CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (booleanSet.has(flag)) {
      if (flag === '--help' || flag === '-h') result.help = true;
      else result[flag.slice(2)] = true;
      continue;
    }
    if (!valueSet.has(flag)) throw new Ws11CliError('Unknown option: ' + flag, { showUsage: true, command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new Ws11CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws11CliError('Duplicate flag: ' + flag, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readM2(parsed) {
  return parsed.m2 ? readJsonFile(parsed.m2, 'WS10 acceptance evidence') : null;
}

async function readJsonFile(filePath, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws11CliError('A ' + label + ' path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws11CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws11CliError('Cannot read ' + label + ' file');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws11CliError('Invalid JSON in ' + label + ' file');
  }
}

async function writeNewJson(filePath, value, label = 'output') {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws11CliError('An --out path is required', { showUsage: true });
  }
  const target = resolve(filePath);
  try {
    await writeFile(target, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new Ws11CliError('Refusing to overwrite existing ' + label + ' file: ' + target);
    throw error;
  }
  return target;
}

function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, {});
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS11_CLI_USAGE.catalog + '\n' };
  const repositoryEvidence = collectRepositoryEvidence();
  const catalog = buildWs11Catalog({ repositoryEvidence });
  const ok = repositoryEvidence.ok && catalog.baseline.ok && catalog.conventions.ok &&
    catalog.catalogMatrix.validation.ok && catalog.pathAssignments.validation.ok;
  return {
    exitCode: ok ? 0 : 1,
    output: {
      schema: WS11_CLI_SCHEMA,
      version: WS11_CLI_VERSION,
      command: 'catalog',
      ok,
      catalog
    }
  };
}

function baselineCommand(args) {
  const parsed = parseOptions('baseline', args, {});
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS11_CLI_USAGE.baseline + '\n' };
  const report = buildM2BaselineReport();
  return {
    exitCode: report.ok ? 0 : 1,
    output: {
      schema: WS11_CLI_SCHEMA,
      version: WS11_CLI_VERSION,
      command: 'baseline',
      ok: report.ok,
      digest: computeBaselineDigest(report),
      baseline: report
    }
  };
}

function conventionsCommand(args) {
  const parsed = parseOptions('conventions', args, {});
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS11_CLI_USAGE.conventions + '\n' };
  const repositoryEvidence = collectRepositoryEvidence();
  const report = confirmM2Conventions(collectM2ConventionObservations(), repositoryEvidence);
  return {
    exitCode: report.ok ? 0 : 1,
    output: {
      schema: WS11_CLI_SCHEMA,
      version: WS11_CLI_VERSION,
      command: 'conventions',
      ok: report.ok,
      repository: {
        ok: repositoryEvidence.ok,
        summary: repositoryEvidence.summary
      },
      conventions: report
    }
  };
}

async function planCommand(args) {
  const parsed = parseOptions('plan', args, { valueFlags: ['--out', '--m2'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS11_CLI_USAGE.plan + '\n' };
  const repositoryEvidence = collectRepositoryEvidence();
  const baseline = buildM2BaselineReport();
  const conventions = confirmM2Conventions(collectM2ConventionObservations(), repositoryEvidence);
  let plan = null;
  try {
    plan = buildScopedPlan({ m2: await readM2(parsed), baselineReport: baseline, conventionsReport: conventions, repositoryEvidence });
  } catch (error) {
    return {
      exitCode: 1,
      output: {
        schema: WS11_CLI_SCHEMA,
        version: WS11_CLI_VERSION,
        command: 'plan',
        ok: false,
        error: {
          code: error?.code ?? 'plan_build_failed',
          message: error?.message ?? 'Scoped plan could not be built',
          errors: error?.errors ?? []
        },
        baseline: {
          ok: baseline.ok,
          status: baseline.status,
          summary: baseline.summary
        },
        conventions: {
          ok: conventions.ok,
          status: conventions.status,
          summary: conventions.summary
        },
        repository: {
          ok: repositoryEvidence.ok,
          summary: repositoryEvidence.summary
        }
      }
    };
  }
  let outputPath = null;
  if (parsed.out) outputPath = await writeNewJson(parsed.out, plan, 'plan');
  const approval = plan ? buildOwnerApprovalRequirements(plan) : null;
  return {
    exitCode: plan.baseline.report.ok && plan.conventions.report.ok ? 0 : 1,
    output: {
      schema: WS11_CLI_SCHEMA,
      version: WS11_CLI_VERSION,
      command: 'plan',
      ok: Boolean(plan),
      outputPath,
      planDigest: plan.planDigest,
      status: plan.status,
      ownerApproval: approval,
      plan
    }
  };
}

async function verifyPlanCommand(args) {
  const parsed = parseOptions('verify-plan', args, { valueFlags: ['--plan', '--digest'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS11_CLI_USAGE['verify-plan'] + '\n' };
  if (!parsed.plan) throw new Ws11CliError('A --plan path is required', { showUsage: true, command: 'verify-plan' });
  const plan = await readJsonFile(parsed.plan, 'plan');
  const liveBaseline = buildM2BaselineReport();
  const liveBaselineDigest = computeBaselineDigest(liveBaseline);
  const validation = validateScopedPlan(plan, {
    expectedPlanDigest: parsed.digest ?? null,
    expectedBaselineDigest: liveBaselineDigest
  });
  const liveBaselineMatches = plan?.baseline?.digest === liveBaselineDigest;
  return {
    exitCode: validation.ok && liveBaselineMatches ? 0 : 1,
    output: {
      schema: WS11_CLI_SCHEMA,
      version: WS11_CLI_VERSION,
      command: 'verify-plan',
      ...validation,
      liveBaselineDigest,
      liveBaselineMatches
    }
  };
}

async function verifyApprovalCommand(args) {
  const parsed = parseOptions('verify-approval', args, { valueFlags: ['--plan', '--approval', '--digest', '--m2'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS11_CLI_USAGE['verify-approval'] + '\n' };
  if (!parsed.plan) throw new Ws11CliError('A --plan path is required', { showUsage: true, command: 'verify-approval' });
  if (!parsed.approval) throw new Ws11CliError('An --approval path is required', { showUsage: true, command: 'verify-approval' });
  const plan = await readJsonFile(parsed.plan, 'plan');
  const record = await readJsonFile(parsed.approval, 'owner approval');
  const liveBaseline = buildM2BaselineReport();
  const verified = verifyOwnerApproval(record, {
    m2: await readM2(parsed),
    plan,
    expectedPlanDigest: parsed.digest ?? null,
    expectedBaselineDigest: computeBaselineDigest(liveBaseline)
  });
  return {
    exitCode: verified.ok ? 0 : 1,
    output: {
      schema: WS11_CLI_SCHEMA,
      version: WS11_CLI_VERSION,
      command: 'verify-approval',
      ...verified
    }
  };
}

const HANDLERS = Object.freeze({
  catalog: args => Promise.resolve(catalogCommand(args)),
  baseline: args => Promise.resolve(baselineCommand(args)),
  conventions: args => Promise.resolve(conventionsCommand(args)),
  plan: planCommand,
  'verify-plan': verifyPlanCommand,
  'verify-approval': verifyApprovalCommand
});

function usageFor(command) {
  if (command && Object.hasOwn(WS11_CLI_USAGE, command)) return 'Usage: ' + WS11_CLI_USAGE[command];
  return [
    'Usage: node packages/site-spec/src/ws11-confirm/cli.mjs <command> [options]',
    '',
    ...WS11_CLI_COMMANDS.map(commandId =>
      '  ' + commandId.padEnd(17) + ' ' + WS11_CLI_USAGE[commandId].replace(/^node \S+ \S+ /, '')
    ),
    '',
    'All commands are offline; plan writes only a new --out file; verification never records approval.'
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
  if (!WS11_CLI_COMMANDS.includes(command)) {
    io.stderr('WS11 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof Ws11CliError) {
      io.stderr('WS11 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    io.stderr('WS11 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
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
    process.stderr.write('WS11 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}
