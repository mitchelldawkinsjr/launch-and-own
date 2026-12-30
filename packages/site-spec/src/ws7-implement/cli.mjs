#!/usr/bin/env node
// WS7 CLI adapter (Node-only, M2 hub #313, work thread #333).
//
// Commands: validate, preview, build, catalog. Offline only: reads a v2 WS7
// variant spec JSON, validates/composes it deterministically and writes static
// files into a new --out directory. No network, provider call or shared-file
// edit. All rendering/validation logic stays in the pure modules.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS7_VARIANT_IDS,
  WS7_WIRING_PATCH,
  Ws7CompositionError,
  buildVariantCatalog,
  composeVariantSite,
  formatVariantErrors,
  validateVariantComposition
} from './index.mjs';

export const CLI_SCHEMA = 'launch-and-own/ws7-cli';
export const CLI_VERSION = 1;
export const CLI_COMMANDS = Object.freeze(['validate', 'preview', 'build', 'catalog']);
export const PREVIEW_MANIFEST_SCHEMA = 'launch-and-own/ws7-preview-manifest';
export const BUILD_MANIFEST_SCHEMA = 'launch-and-own/ws7-build-manifest';
export const PREVIEW_NOTICE = 'This is an offline WS7 variant preview, not an approved or deployed website.';
export const BUILD_NOTICE = 'Static WS7 variant build output is not an approval or a deployed website.';

const MAX_SPEC_BYTES = 64000;

export const CLI_USAGE = Object.freeze({
  validate: 'node packages/site-spec/src/ws7-implement/cli.mjs validate --input <spec.json> [--scope <scope>] [--origin https://example.com]',
  preview: 'node packages/site-spec/src/ws7-implement/cli.mjs preview --input <spec.json> --out <new-dir> --scope <scope> [--origin https://example.com]',
  build: 'node packages/site-spec/src/ws7-implement/cli.mjs build --input <spec.json> --out <new-dir> --scope <scope> [--origin https://example.com]',
  catalog: 'node packages/site-spec/src/ws7-implement/cli.mjs catalog'
});

export class CliError extends Error {
  constructor(message, { showUsage = false, command = null, code = 'cli_error' } = {}) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.showUsage = showUsage;
    this.command = command;
  }
}

function usageFor(command) {
  if (command && Object.hasOwn(CLI_USAGE, command)) return 'Usage: ' + CLI_USAGE[command];
  return [
    'Usage: node packages/site-spec/src/ws7-implement/cli.mjs <command> [options]',
    '',
    ...CLI_COMMANDS.map(id => '  ' + id.padEnd(9) + ' ' + CLI_USAGE[id].replace(/^node \S+ \S+ /, ''))
  ].join('\n');
}

function parseOptions(command, args, { valueFlags = [], booleanFlags = ['--help', '-h'] } = {}) {
  const result = { help: false };
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set(booleanFlags);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) throw new CliError('Unexpected argument: ' + raw, { showUsage: true, command });
    if (booleanSet.has(raw)) {
      if (raw === '--help' || raw === '-h') result.help = true;
      else {
        const key = raw.slice(2);
        if (Object.hasOwn(result, key)) throw new CliError('Duplicate flag: ' + raw, { showUsage: true, command });
        result[key] = true;
      }
      continue;
    }
    let flag = raw;
    let value;
    if (raw.includes('=')) {
      const split = raw.indexOf('=');
      flag = raw.slice(0, split);
      value = raw.slice(split + 1);
      if (value.length === 0) throw new CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (!valueSet.has(flag)) throw new CliError('Unknown option: ' + flag, { showUsage: true, command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new CliError('Duplicate flag: ' + flag, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readSpecInput(filePath) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new CliError('An --input site spec path is required', { showUsage: true, command: 'validate' });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new CliError('Cannot read site spec file: ' + filePath, { code: 'input_missing' });
    throw new CliError('Cannot read site spec file', { code: 'input_unreadable' });
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_SPEC_BYTES) {
    throw new CliError('Site spec JSON is too large (limit ' + MAX_SPEC_BYTES + ' bytes)', { code: 'input_too_large' });
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new CliError('Invalid JSON in site spec file', { code: 'invalid_json' });
  }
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

function compositionFailure(command, error) {
  const errors = Array.isArray(error.errors) ? error.errors : [];
  return {
    schema: CLI_SCHEMA,
    version: CLI_VERSION,
    command,
    ok: false,
    code: typeof error.code === 'string' ? error.code : 'composition_failed',
    message: typeof error.message === 'string' ? error.message : 'WS7 variant composition failed',
    errors,
    formattedErrors: formatVariantErrors(errors)
  };
}

async function validateInput(parsed, command) {
  const spec = await readSpecInput(parsed.input);
  const options = {};
  if (parsed.scope !== undefined) options.scopeKey = parsed.scope;
  if (parsed.origin !== undefined) options.origin = parsed.origin;
  const validation = validateVariantComposition(spec, {
    ...options,
    requireScope: parsed.scope !== undefined
  });
  return { spec, validation };
}

async function validateCommand(args) {
  const parsed = parseOptions('validate', args, {
    valueFlags: ['--input', '--scope', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + CLI_USAGE.validate + '\n' };
  const { validation } = await validateInput(parsed, 'validate');
  const v = validation.validation;
  const output = {
    schema: CLI_SCHEMA,
    version: CLI_VERSION,
    command: 'validate',
    ok: validation.ok,
    scopeProvided: validation.scopeKeyProvided,
    errors: validation.errors,
    formattedErrors: formatVariantErrors(validation.errors),
    summary: {
      mode: v?.mode ?? null,
      specVersion: v?.specVersion ?? null,
      layout: v?.normalized?.layout ?? null,
      preset: v?.normalized?.preset ?? null,
      colorMode: v?.normalized?.colorMode ?? null,
      density: v?.normalized?.density ?? null,
      moduleIds: Array.isArray(v?.normalized?.modules) ? v.normalized.modules.map(entry => entry.id) : [],
      moduleCount: Array.isArray(v?.modules) ? v.modules.length : 0,
      pageCount: Array.isArray(v?.pages) ? v.pages.length : 0,
      instancePlanBuilt: Boolean(v?.instancePlan),
      dependencySummary: validation.dependencies?.summary ?? null,
      origin: validation.origin,
      rendererCount: validation.rendererIds.length
    }
  };
  return { exitCode: validation.ok ? 0 : 1, output };
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new CliError('Refusing unsafe output path', { code: 'unsafe_output_path' });
  }
}

async function prepareOutputDirectory(out) {
  if (typeof out !== 'string' || out.trim().length === 0) {
    throw new CliError('A --out directory is required', { showUsage: true });
  }
  const root = resolve(out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new CliError(
        'Output directory already exists: ' + root + '. Choose a new --out path, or remove that folder if it is only a local preview.',
        { code: 'output_exists' }
      );
    }
    if (error && error.code === 'ENOENT') {
      throw new CliError('Parent directory does not exist for --out: ' + root, { code: 'output_parent_missing' });
    }
    throw error;
  }
  return root;
}

async function writeBundleFiles(root, bundle) {
  for (const file of bundle.files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new CliError('Refusing output outside --out', { code: 'unsafe_output_path' });
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

async function writeOutputCommand(args, command) {
  const parsed = parseOptions(command, args, {
    valueFlags: ['--input', '--out', '--scope', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + CLI_USAGE[command] + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new CliError('A --out directory is required', { showUsage: true, command });
  }
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new CliError('A --scope value is required for ' + command, { showUsage: true, command });
  }
  const spec = await readSpecInput(parsed.input);
  const options = { scopeKey: parsed.scope };
  if (parsed.origin !== undefined) options.origin = parsed.origin;
  const bundle = composeVariantSite(spec, options);
  const root = await prepareOutputDirectory(parsed.out);
  await writeBundleFiles(root, bundle);
  const manifest = {
    schema: command === 'preview' ? PREVIEW_MANIFEST_SCHEMA : BUILD_MANIFEST_SCHEMA,
    version: 1,
    command,
    ok: true,
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    mode: bundle.mode,
    variants: bundle.variants,
    files: bundle.files.map(fileSummary),
    exportManifest: bundle.exportManifest,
    seo: bundle.seo,
    localAssets: bundle.localAssets,
    summary: bundle.summary,
    notice: command === 'preview' ? PREVIEW_NOTICE : BUILD_NOTICE
  };
  const manifestName = command === 'preview' ? 'ws7-preview-manifest.json' : 'ws7-build-manifest.json';
  await writeFile(join(root, manifestName), JSON.stringify(manifest, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return {
    exitCode: 0,
    output: {
      schema: CLI_SCHEMA,
      version: CLI_VERSION,
      command,
      ok: true,
      outDir: root,
      manifest: manifestName,
      files: manifest.files,
      summary: bundle.summary,
      notice: manifest.notice
    }
  };
}

async function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, { valueFlags: [] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + CLI_USAGE.catalog + '\n' };
  return {
    exitCode: 0,
    output: {
      schema: CLI_SCHEMA,
      version: CLI_VERSION,
      command: 'catalog',
      ok: true,
      cli: {
        schema: CLI_SCHEMA,
        version: CLI_VERSION,
        commands: CLI_COMMANDS,
        usage: CLI_USAGE
      },
      wiring: WS7_WIRING_PATCH,
      variantIds: WS7_VARIANT_IDS,
      catalog: buildVariantCatalog()
    }
  };
}

export async function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    return { exitCode: command === 'help' || command === '--help' || command === '-h' ? 0 : 2, text: usageFor(null) + '\n' };
  }
  try {
    if (command === 'validate') return await validateCommand(rest);
    if (command === 'preview' || command === 'build') return await writeOutputCommand(rest, command);
    if (command === 'catalog') return await catalogCommand(rest);
    throw new CliError('Unknown command: ' + command, { showUsage: true });
  } catch (error) {
    if (error instanceof CliError) {
      return {
        exitCode: 2,
        output: {
          schema: CLI_SCHEMA,
          version: CLI_VERSION,
          command: CLI_COMMANDS.includes(command) ? command : null,
          ok: false,
          code: error.code ?? 'cli_error',
          message: error.message,
          usage: error.showUsage ? usageFor(error.command ?? null) : undefined
        }
      };
    }
    if (error instanceof Ws7CompositionError) {
      return { exitCode: 1, output: compositionFailure(command, error) };
    }
    return {
      exitCode: 1,
      output: {
        schema: CLI_SCHEMA,
        version: CLI_VERSION,
        command: CLI_COMMANDS.includes(command) ? command : null,
        ok: false,
        code: typeof error?.code === 'string' ? error.code : 'cli_failed',
        message: error instanceof Error ? error.message : 'CLI failed'
      }
    };
  }
}

async function main() {
  const result = await runCli(process.argv.slice(2));
  if (result.text !== undefined) process.stdout.write(result.text);
  else process.stdout.write(JSON.stringify(result.output, null, 2) + '\n');
  process.exitCode = result.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
