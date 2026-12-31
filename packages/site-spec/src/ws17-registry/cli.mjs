#!/usr/bin/env node
// WS17 CLI adapter (Node-only, M3 hub #313, work thread #361).
// Commands: catalog, validate, render. Offline deterministic JSON evidence.
// All reconciliation logic lives in the pure index entry point.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS17_CLI_SCHEMA,
  WS17_CLI_VERSION,
  WS17_EXPORT_NOTICE,
  WS17_FIXTURE_SCHEMA,
  buildWs17Catalog,
  buildWs17ReconciliationReport,
  formatWs17Errors,
  renderIsolatedModule,
  validateWs17ModuleFixtures
} from './index.mjs';

const DEFAULT_FIXTURES = fileURLToPath(new URL('./fixtures/module-fixtures.ws17.json', import.meta.url));
const MAX_JSON_BYTES = 512000;

export const WS17_CLI_COMMANDS = Object.freeze(['catalog', 'validate', 'render']);

export const WS17_CLI_USAGE = Object.freeze({
  catalog: 'node packages/site-spec/src/ws17-registry/cli.mjs catalog [--out <new-file>]',
  validate: 'node packages/site-spec/src/ws17-registry/cli.mjs validate [--fixtures <file>] [--out <new-file>]',
  render: 'node packages/site-spec/src/ws17-registry/cli.mjs render --module <variant-id> [--preset fieldnote|signal] [--fixtures <file>] [--out <new-file>]'
});

export class Ws17CliError extends Error {
  constructor(message, { command = null } = {}) {
    super(message);
    this.name = 'Ws17CliError';
    this.command = command;
  }
}

function parseOptions(command, args) {
  const valueFlags = command === 'render'
    ? ['module', 'preset', 'fixtures', 'out']
    : command === 'validate'
      ? ['fixtures', 'out']
      : ['out'];
  const result = { help: false };
  const allowed = new Set(['--help', '-h', ...valueFlags.map(flag => '--' + flag)]);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) throw new Ws17CliError('Unexpected argument: ' + raw, { command });
    if (raw === '--help' || raw === '-h') {
      result.help = true;
      continue;
    }
    let flag = raw;
    let value;
    if (raw.includes('=')) {
      const split = raw.indexOf('=');
      flag = raw.slice(0, split);
      value = raw.slice(split + 1);
      if (value.length === 0) throw new Ws17CliError('Missing value for ' + flag, { command });
    }
    if (!allowed.has(flag)) throw new Ws17CliError('Unknown option: ' + flag, { command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].length === 0) {
        throw new Ws17CliError('Missing value for ' + flag, { command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws17CliError('Duplicate flag: ' + flag, { command });
    result[key] = value;
  }
  return result;
}

async function readJsonFile(filePath, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws17CliError('A fixture path is required');
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws17CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws17CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_JSON_BYTES) {
    throw new Ws17CliError(label + ' JSON exceeds ' + MAX_JSON_BYTES + ' bytes');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws17CliError('Invalid JSON in ' + label + ' file');
  }
}

async function writeNewJson(out, value) {
  if (typeof out !== 'string' || out.trim().length === 0) throw new Ws17CliError('An --out path is required');
  const target = resolve(out);
  if (target === resolve(DEFAULT_FIXTURES)) throw new Ws17CliError('Refusing to overwrite the bundled fixture file');
  try {
    await mkdir(dirname(target), { recursive: false });
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw new Ws17CliError('Cannot create parent directory for --out');
  }
  try {
    await writeFile(target, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new Ws17CliError('Output file already exists: ' + target);
    throw new Ws17CliError('Cannot write output file: ' + target);
  }
  return target;
}

function output(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

async function runCatalog(parsed) {
  const catalog = buildWs17Catalog();
  const result = {
    schema: WS17_CLI_SCHEMA,
    version: WS17_CLI_VERSION,
    command: 'catalog',
    ok: true,
    notice: WS17_EXPORT_NOTICE,
    catalog
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, catalog);
  output(result);
  return 0;
}

async function loadFixtureSet(parsed) {
  const fixturePath = parsed.fixtures ?? DEFAULT_FIXTURES;
  const fixtureSet = await readJsonFile(fixturePath, 'module fixture');
  if (!fixtureSet || fixtureSet.schema !== WS17_FIXTURE_SCHEMA) {
    throw new Ws17CliError('Fixture file must use schema ' + WS17_FIXTURE_SCHEMA);
  }
  return fixtureSet;
}

async function runValidate(parsed) {
  const fixtureSet = await loadFixtureSet(parsed);
  const report = buildWs17ReconciliationReport(fixtureSet);
  const result = {
    schema: WS17_CLI_SCHEMA,
    version: WS17_CLI_VERSION,
    command: 'validate',
    ok: report.ok,
    digest: report.digest,
    summary: report.summary,
    errors: report.errors,
    formattedErrors: report.errors.length > 0 ? formatWs17Errors(report.errors) : '',
    report
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, report);
  output(result);
  return report.ok ? 0 : 1;
}

async function runRender(parsed) {
  if (typeof parsed.module !== 'string' || parsed.module.length === 0) {
    throw new Ws17CliError('render requires --module <variant-id>');
  }
  const preset = parsed.preset ?? 'fieldnote';
  if (preset !== 'fieldnote' && preset !== 'signal') {
    throw new Ws17CliError('--preset must be fieldnote or signal');
  }
  const fixtureSet = await loadFixtureSet(parsed);
  const validation = validateWs17ModuleFixtures(fixtureSet);
  if (!validation.ok) {
    const result = {
      schema: WS17_CLI_SCHEMA,
      version: WS17_CLI_VERSION,
      command: 'render',
      ok: false,
      errors: validation.errors,
      formattedErrors: formatWs17Errors(validation.errors)
    };
    output(result);
    return 1;
  }
  const fixtureCase = validation.cases.find(entry => entry.moduleId === parsed.module && entry.preset === preset);
  if (!fixtureCase) {
    throw new Ws17CliError('No fixture case for ' + parsed.module + ' in ' + preset);
  }
  const renderResult = renderIsolatedModule(fixtureCase);
  const result = {
    schema: WS17_CLI_SCHEMA,
    version: WS17_CLI_VERSION,
    command: 'render',
    ok: Object.values(renderResult.checks).every(Boolean),
    render: renderResult
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, renderResult);
  output(result);
  return result.ok ? 0 : 1;
}

export async function runCli(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (!command || command === '--help' || command === '-h') {
    output({
      schema: WS17_CLI_SCHEMA,
      version: WS17_CLI_VERSION,
      command: 'help',
      ok: true,
      commands: WS17_CLI_COMMANDS,
      usage: WS17_CLI_USAGE
    });
    return 0;
  }
  if (!WS17_CLI_COMMANDS.includes(command)) {
    output({
      schema: WS17_CLI_SCHEMA,
      version: WS17_CLI_VERSION,
      command,
      ok: false,
      error: 'Unknown command',
      commands: WS17_CLI_COMMANDS,
      usage: WS17_CLI_USAGE
    });
    return 1;
  }
  try {
    const parsed = parseOptions(command, argv.slice(1));
    if (parsed.help) {
      output({
        schema: WS17_CLI_SCHEMA,
        version: WS17_CLI_VERSION,
        command: 'help',
        ok: true,
        commands: WS17_CLI_COMMANDS,
        usage: WS17_CLI_USAGE
      });
      return 0;
    }
    if (command === 'catalog') return await runCatalog(parsed);
    if (command === 'validate') return await runValidate(parsed);
    return await runRender(parsed);
  } catch (error) {
    const code = error instanceof Ws17CliError ? 'cli_error' : 'unexpected_error';
    output({
      schema: WS17_CLI_SCHEMA,
      version: WS17_CLI_VERSION,
      command,
      ok: false,
      code,
      message: error instanceof Error ? error.message : 'WS17 CLI failed'
    });
    return 1;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const status = await runCli();
  process.exitCode = status;
}
