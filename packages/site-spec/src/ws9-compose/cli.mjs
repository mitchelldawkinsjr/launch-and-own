#!/usr/bin/env node
// WS9 CLI adapter (Node-only, M2 hub #313, work thread #335).
// Commands: validate, preview, build, catalog, examples. Offline; new output
// directories only; deterministic JSON evidence. All rendering and validation
// logic lives in the pure modules.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS9_CLI_SCHEMA,
  WS9_CLI_VERSION,
  WS9_PREVIEW_NOTICE,
  WS9_BUILD_NOTICE,
  Ws9CompositionError,
  buildModuleExamples,
  buildWs9Catalog,
  composeWs9Site,
  formatWs9CompositionErrors,
  validateWs9ForComposition
} from './index.mjs';

export const WS9_PREVIEW_MANIFEST_SCHEMA = 'launch-and-own/ws9-preview-manifest';
export const WS9_BUILD_MANIFEST_SCHEMA = 'launch-and-own/ws9-build-manifest';
export const WS9_CLI_COMMANDS = Object.freeze(['validate', 'preview', 'build', 'catalog', 'examples']);

const MAX_SPEC_BYTES = 64000;

export const WS9_CLI_USAGE = Object.freeze({
  validate: 'node packages/site-spec/src/ws9-compose/cli.mjs validate --input <spec.json> [--scope <scope>] [--origin https://example.com]',
  preview: 'node packages/site-spec/src/ws9-compose/cli.mjs preview --input <spec.json> --out <new-dir> --scope <scope> [--origin https://example.com]',
  build: 'node packages/site-spec/src/ws9-compose/cli.mjs build --input <spec.json> --out <new-dir> --scope <scope> [--origin https://example.com]',
  catalog: 'node packages/site-spec/src/ws9-compose/cli.mjs catalog',
  examples: 'node packages/site-spec/src/ws9-compose/cli.mjs examples'
});

export class Ws9CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'Ws9CliError';
    this.showUsage = showUsage;
    this.command = command;
  }
}

function parseOptions(command, args, { valueFlags = [], booleanFlags = ['--help', '-h'] } = {}) {
  const result = { help: false };
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set(booleanFlags);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) throw new Ws9CliError('Unexpected argument: ' + raw, { showUsage: true, command });
    if (booleanSet.has(raw)) {
      if (raw === '--help' || raw === '-h') result.help = true;
      continue;
    }
    let flag = raw;
    let value;
    if (raw.includes('=')) {
      const split = raw.indexOf('=');
      flag = raw.slice(0, split);
      value = raw.slice(split + 1);
      if (value.length === 0) throw new Ws9CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (!valueSet.has(flag)) throw new Ws9CliError('Unknown option: ' + flag, { showUsage: true, command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new Ws9CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws9CliError('Duplicate flag: ' + flag, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readJsonInput(filePath, maxBytes, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws9CliError('A --input path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws9CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws9CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw new Ws9CliError(label + ' JSON is too large (limit ' + maxBytes + ' bytes)');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws9CliError('Invalid JSON in ' + label + ' file');
  }
}

function compositionFailure(command, error) {
  const errors = Array.isArray(error.errors) ? error.errors : [];
  return {
    schema: WS9_CLI_SCHEMA,
    version: WS9_CLI_VERSION,
    command,
    ok: false,
    code: typeof error.code === 'string' ? error.code : 'composition_failed',
    message: typeof error.message === 'string' ? error.message : 'WS9 composition failed',
    errors,
    formattedErrors: formatWs9CompositionErrors(errors)
  };
}

async function prepareOutputDirectory(out) {
  if (typeof out !== 'string' || out.trim().length === 0) {
    throw new Ws9CliError('A --out directory is required', { showUsage: true });
  }
  const root = resolve(out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws9CliError('Output directory already exists: ' + root + '. Choose a new --out path.');
    }
    if (error && error.code === 'ENOENT') throw new Ws9CliError('Parent directory does not exist for --out: ' + root);
    throw error;
  }
  return root;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new Ws9CliError('Refusing unsafe output path');
  }
}

async function writeComposedFiles(root, files) {
  for (const file of files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Ws9CliError('Refusing output outside --out');
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

async function writeJsonFile(root, fileName, value) {
  assertSafeLocalPath(fileName);
  await writeFile(join(root, fileName), JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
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

async function validateCommand(args) {
  const parsed = parseOptions('validate', args, {
    valueFlags: ['--input', '--scope', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS9_CLI_USAGE.validate + '\n' };
  if (typeof parsed.input !== 'string' || parsed.input.trim().length === 0) {
    throw new Ws9CliError('A --input proof spec path is required', { showUsage: true });
  }
  const spec = await readJsonInput(parsed.input, MAX_SPEC_BYTES, 'proof spec');
  const validation = validateWs9ForComposition(spec, {
    ...(parsed.scope !== undefined ? { scopeKey: parsed.scope } : {}),
    ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
    requireScope: parsed.scope !== undefined
  });
  const v = validation.validation;
  const output = {
    schema: WS9_CLI_SCHEMA,
    version: WS9_CLI_VERSION,
    command: 'validate',
    ok: validation.ok,
    scopeProvided: validation.scopeKeyProvided,
    errors: validation.errors,
    formattedErrors: formatWs9CompositionErrors(validation.errors),
    summary: {
      mode: v?.mode ?? null,
      specVersion: v?.specVersion ?? null,
      layout: v?.normalized?.layout ?? null,
      preset: v?.normalized?.preset ?? null,
      colorMode: v?.normalized?.colorMode ?? null,
      density: v?.normalized?.density ?? null,
      branding: v?.normalized?.branding ?? {},
      brandName: v?.appearance?.brandName ?? null,
      moduleCount: Array.isArray(v?.modules) ? v.modules.length : 0,
      pageCount: Array.isArray(v?.pages) ? v.pages.length : 0,
      instancePlanBuilt: Boolean(v?.instancePlan),
      dependencySummary: validation.dependencies?.summary ?? null,
      origin: validation.origin,
      rendererCount: validation.rendererIds.length,
      composition: v?.composition ?? null
    }
  };
  return { exitCode: validation.ok ? 0 : 1, output };
}

async function buildOrPreview(command, args) {
  const parsed = parseOptions(command, args, {
    valueFlags: ['--input', '--out', '--scope', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS9_CLI_USAGE[command] + '\n' };
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new Ws9CliError('A --scope is required for ' + command, { showUsage: true, command });
  }
  if (typeof parsed.input !== 'string' || parsed.input.trim().length === 0) {
    throw new Ws9CliError('A --input proof spec path is required', { showUsage: true });
  }
  const spec = await readJsonInput(parsed.input, MAX_SPEC_BYTES, 'proof spec');
  let bundle;
  try {
    bundle = composeWs9Site(spec, {
      scopeKey: parsed.scope,
      ...(parsed.origin !== undefined ? { origin: parsed.origin } : {})
    });
  } catch (error) {
    if (error instanceof Ws9CompositionError) return { exitCode: 1, output: compositionFailure(command, error) };
    throw error;
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  await writeJsonFile(root, 'design-export.json', bundle.exportManifest);
  const manifestFile = command === 'preview' ? 'preview-manifest.json' : 'build-manifest.json';
  const manifestSchema = command === 'preview' ? WS9_PREVIEW_MANIFEST_SCHEMA : WS9_BUILD_MANIFEST_SCHEMA;
  const notice = command === 'preview' ? WS9_PREVIEW_NOTICE : WS9_BUILD_NOTICE;
  const manifest = {
    schema: manifestSchema,
    version: 1,
    mode: bundle.mode,
    notice,
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    branding: bundle.branding,
    brandName: bundle.brandName,
    specDigest: bundle.exportManifest.specDigest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    files: bundle.files.map(fileSummary),
    composition: bundle.composition,
    summary: bundle.summary,
    seo: {
      origin: bundle.seo.origin,
      canonicalLinkEmitted: bundle.seo.canonicalLinkEmitted,
      canonicalLinkPolicy: bundle.seo.canonicalLinkPolicy,
      notice: bundle.seo.notice,
      pages: bundle.seo.pages,
      sitemap: bundle.seo.sitemap,
      robots: bundle.seo.robots,
      files: bundle.seo.files.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      }))
    },
    localAssets: {
      schema: bundle.localAssets.schema,
      version: bundle.localAssets.version,
      count: bundle.localAssets.count,
      items: bundle.localAssets.items
    },
    dependencies: bundle.dependencies
  };
  await writeJsonFile(root, manifestFile, manifest);
  return {
    exitCode: 0,
    output: {
      schema: WS9_CLI_SCHEMA,
      version: WS9_CLI_VERSION,
      command,
      ok: true,
      mode: bundle.mode,
      outputDirectory: root,
      pageCount: bundle.renderResult.pages.length,
      fileCount: bundle.files.length,
      files: bundle.files.map(fileSummary),
      designExport: 'design-export.json',
      manifest: manifestFile,
      approvalDigest: bundle.exportManifest.approvalDigest,
      specDigest: bundle.exportManifest.specDigest,
      composition: {
        moduleOrder: bundle.composition.moduleOrder,
        repeatedModuleIds: bundle.composition.repeatedModuleIds,
        omittedOriginalVariants: bundle.composition.omittedOriginalVariants,
        branding: bundle.composition.branding
      },
      notice
    }
  };
}

async function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, { valueFlags: [] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS9_CLI_USAGE.catalog + '\n' };
  return {
    exitCode: 0,
    output: {
      schema: WS9_CLI_SCHEMA,
      version: WS9_CLI_VERSION,
      command: 'catalog',
      ok: true,
      catalog: buildWs9Catalog()
    }
  };
}

async function examplesCommand(args) {
  const parsed = parseOptions('examples', args, { valueFlags: [] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS9_CLI_USAGE.examples + '\n' };
  return {
    exitCode: 0,
    output: {
      schema: WS9_CLI_SCHEMA,
      version: WS9_CLI_VERSION,
      command: 'examples',
      ok: true,
      examples: buildModuleExamples()
    }
  };
}

const HANDLERS = Object.freeze({
  validate: validateCommand,
  preview: args => buildOrPreview('preview', args),
  build: args => buildOrPreview('build', args),
  catalog: catalogCommand,
  examples: examplesCommand
});

function usageFor(command) {
  if (command && Object.hasOwn(WS9_CLI_USAGE, command)) return 'Usage: ' + WS9_CLI_USAGE[command];
  return [
    'Usage: node packages/site-spec/src/ws9-compose/cli.mjs <command> [options]',
    '',
    ...WS9_CLI_COMMANDS.map(commandId =>
      '  ' + commandId.padEnd(9) + ' ' + WS9_CLI_USAGE[commandId].replace(/^node \S+ \S+ /, '')
    ),
    '',
    'Run a command with --help for its exact flags. Rendering is offline and needs no network.'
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
  if (!WS9_CLI_COMMANDS.includes(command)) {
    io.stderr('WS9 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof Ws9CliError) {
      io.stderr('WS9 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    if (error instanceof Ws9CompositionError) {
      io.stdout(JSON.stringify(compositionFailure(command, error), null, 2) + '\n');
      return 1;
    }
    io.stderr('WS9 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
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
    process.stderr.write('WS9 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}
