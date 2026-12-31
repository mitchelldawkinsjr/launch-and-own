#!/usr/bin/env node
// WS18 CLI adapter (Node-only, M4 hub #313).
// Commands: catalog, validate, build. Offline deterministic JSON evidence.
// All validation/composition logic lives in the pure index entry point.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WS18_CLI_SCHEMA,
  WS18_CLI_VERSION,
  WS18_EXPORT_NOTICE,
  Ws18CompositionError,
  buildWs18Catalog,
  composeWs18Site,
  formatWs18CompositionErrors,
  validateWs18ForComposition
} from './index.mjs';

export const WS18_CLI_COMMANDS = Object.freeze(['catalog', 'validate', 'build']);
const MAX_SPEC_BYTES = 64000;

export const WS18_CLI_USAGE = Object.freeze({
  catalog: 'node packages/site-spec/src/ws18-industry/cli.mjs catalog [--out <new-file>]',
  validate: 'node packages/site-spec/src/ws18-industry/cli.mjs validate --input <spec.json> [--scope <scope>] [--origin https://example.com]',
  build: 'node packages/site-spec/src/ws18-industry/cli.mjs build --input <spec.json> --out <new-dir> --scope <scope> [--origin https://example.com]'
});

export class Ws18CliError extends Error {
  constructor(message, { command = null } = {}) {
    super(message);
    this.name = 'Ws18CliError';
    this.command = command;
  }
}

function parseOptions(command, args, valueFlags) {
  const result = { help: false };
  const allowed = new Set(['--help', '-h', ...valueFlags.map(flag => '--' + flag)]);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) throw new Ws18CliError('Unexpected argument: ' + raw, { command });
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
      if (value.length === 0) throw new Ws18CliError('Missing value for ' + flag, { command });
    }
    if (!allowed.has(flag)) throw new Ws18CliError('Unknown option: ' + flag, { command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].length === 0) {
        throw new Ws18CliError('Missing value for ' + flag, { command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws18CliError('Duplicate flag: ' + flag, { command });
    result[key] = value;
  }
  return result;
}

async function readJsonInput(filePath, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws18CliError('A --input path is required');
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws18CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws18CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_SPEC_BYTES) {
    throw new Ws18CliError(label + ' JSON exceeds ' + MAX_SPEC_BYTES + ' bytes');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws18CliError('Invalid JSON in ' + label + ' file');
  }
}

async function writeNewJson(out, value) {
  if (typeof out !== 'string' || out.trim().length === 0) throw new Ws18CliError('An --out path is required');
  const target = resolve(out);
  try {
    await mkdir(dirname(target), { recursive: false });
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw new Ws18CliError('Cannot create parent directory for --out');
  }
  try {
    await writeFile(target, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new Ws18CliError('Output file already exists: ' + target);
    throw new Ws18CliError('Cannot write output file: ' + target);
  }
  return target;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new Ws18CliError('Refusing unsafe output path');
  }
}

async function prepareOutputDirectory(out) {
  if (typeof out !== 'string' || out.trim().length === 0) {
    throw new Ws18CliError('A --out directory is required');
  }
  const root = resolve(out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws18CliError('Output directory already exists: ' + root + '. Choose a new --out path.');
    }
    if (error && error.code === 'ENOENT') throw new Ws18CliError('Parent directory does not exist for --out: ' + root);
    throw error;
  }
  return root;
}

async function writeComposedFiles(root, files) {
  for (const file of files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Ws18CliError('Refusing output outside --out');
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

function output(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

function failure(command, error) {
  const errors = Array.isArray(error?.errors) ? error.errors : [];
  return {
    schema: WS18_CLI_SCHEMA,
    version: WS18_CLI_VERSION,
    command,
    ok: false,
    code: typeof error?.code === 'string' ? error.code : 'cli_error',
    message: typeof error?.message === 'string' ? error.message : 'WS18 CLI command failed',
    errors,
    formattedErrors: errors.length > 0 ? formatWs18CompositionErrors(errors) : ''
  };
}

function fileSummary(file) {
  return {
    path: file.path,
    localPath: file.localPath,
    kind: file.kind,
    contentType: file.contentType,
    sha256: file.sha256,
    bytes: file.bytes,
    ...(file.page ? { page: file.page } : {})
  };
}

async function runCatalog(args) {
  const parsed = parseOptions('catalog', args, ['out']);
  if (parsed.help) {
    console.log('Usage: ' + WS18_CLI_USAGE.catalog);
    return 0;
  }
  const catalog = buildWs18Catalog();
  const result = {
    schema: WS18_CLI_SCHEMA,
    version: WS18_CLI_VERSION,
    command: 'catalog',
    ok: true,
    notice: WS18_EXPORT_NOTICE,
    catalog
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, catalog);
  output(result);
  return 0;
}

async function runValidate(args) {
  const parsed = parseOptions('validate', args, ['input', 'scope', 'origin']);
  if (parsed.help) {
    console.log('Usage: ' + WS18_CLI_USAGE.validate);
    return 0;
  }
  const spec = await readJsonInput(parsed.input, 'industry spec');
  const options = {
    requireScope: parsed.scope !== undefined
  };
  if (parsed.scope !== undefined) options.scopeKey = parsed.scope;
  if (parsed.origin !== undefined) options.origin = parsed.origin;
  const checked = validateWs18ForComposition(spec, options);
  const validation = checked.validation;
  const result = {
    schema: WS18_CLI_SCHEMA,
    version: WS18_CLI_VERSION,
    command: 'validate',
    ok: checked.ok,
    scopeProvided: checked.scopeKeyProvided,
    errors: checked.errors,
    formattedErrors: checked.errors.length > 0 ? formatWs18CompositionErrors(checked.errors) : '',
    summary: {
      mode: validation?.mode ?? null,
      specVersion: validation?.specVersion ?? null,
      industry: validation?.normalized?.industry ?? null,
      layout: validation?.normalized?.layout ?? null,
      preset: validation?.normalized?.preset ?? null,
      colorMode: validation?.normalized?.colorMode ?? null,
      density: validation?.normalized?.density ?? null,
      branding: validation?.normalized?.branding ?? {},
      brandName: validation?.appearance?.brandName ?? null,
      contrastPasses: validation?.appearance?.contrastPasses ?? null,
      moduleCount: Array.isArray(validation?.modules) ? validation.modules.length : 0,
      pageCount: Array.isArray(validation?.pages) ? validation.pages.length : 0,
      variantCount: validation?.composition?.usedCatalogVariants?.length ?? 0,
      instancePlanBuilt: Boolean(validation?.instancePlan),
      dependencySummary: checked.dependencies?.summary ?? null
    },
    validation: validation
      ? {
        schema: validation.schema,
        version: validation.version,
        specVersion: validation.specVersion,
        mode: validation.mode,
        normalized: validation.normalized,
        appearance: validation.appearance,
        pages: validation.pages,
        composition: validation.composition
      }
      : null
  };
  output(result);
  return checked.ok ? 0 : 1;
}

async function runBuild(args) {
  const parsed = parseOptions('build', args, ['input', 'out', 'scope', 'origin']);
  if (parsed.help) {
    console.log('Usage: ' + WS18_CLI_USAGE.build);
    return 0;
  }
  if (typeof parsed.scope !== 'string' || parsed.scope.length === 0) {
    throw new Ws18CliError('build requires --scope <opaque-scope>');
  }
  const spec = await readJsonInput(parsed.input, 'industry spec');
  const composeOptions = { scopeKey: parsed.scope };
  if (parsed.origin !== undefined) composeOptions.origin = parsed.origin;
  const bundle = composeWs18Site(spec, composeOptions);
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  await writeFile(join(root, 'design-export.json'), JSON.stringify(bundle.exportManifest, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  await writeFile(join(root, 'site-spec.json'), JSON.stringify(spec, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  const result = {
    schema: WS18_CLI_SCHEMA,
    version: WS18_CLI_VERSION,
    command: 'build',
    ok: true,
    notice: WS18_EXPORT_NOTICE,
    writtenTo: root,
    summary: {
      ...bundle.summary,
      industry: bundle.industry,
      mode: bundle.mode,
      preset: bundle.preset,
      colorMode: bundle.colorMode,
      density: bundle.density,
      brandName: bundle.brandName,
      variants: bundle.variants
    },
    files: bundle.files.map(fileSummary),
    exportManifest: bundle.exportManifest,
    assetRights: {
      count: bundle.assetRights.count,
      licensedCount: bundle.assetRights.licensedCount,
      rightsCounts: bundle.assetRights.rightsCounts
    }
  };
  output(result);
  return 0;
}

async function main(argv) {
  const [command, ...args] = argv;
  if (!command || command === '--help' || command === '-h') {
    console.log('Usage: node packages/site-spec/src/ws18-industry/cli.mjs <catalog|validate|build> [options]');
    console.log(WS18_EXPORT_NOTICE);
    return 0;
  }
  try {
    if (command === 'catalog') return await runCatalog(args);
    if (command === 'validate') return await runValidate(args);
    if (command === 'build') return await runBuild(args);
    output({
      schema: WS18_CLI_SCHEMA,
      version: WS18_CLI_VERSION,
      command,
      ok: false,
      error: 'Unknown command',
      message: 'Unknown command: ' + command,
      commands: WS18_CLI_COMMANDS
    });
    return 1;
  } catch (error) {
    const normalized = error instanceof Ws18CompositionError ? error : error;
    output(failure(command, normalized));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2));
}

export { main as runWs18Cli };
