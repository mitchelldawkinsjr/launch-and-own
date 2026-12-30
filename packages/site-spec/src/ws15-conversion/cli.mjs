#!/usr/bin/env node
// WS15 CLI adapter (Node-only, M3 hub #313, work thread #359).
// Commands: validate, preview, build, catalog. Offline; new output directories
// only; deterministic JSON evidence. All rendering/validation logic lives in
// the pure modules.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS15_CLI_SCHEMA,
  WS15_CLI_VERSION,
  Ws15CompositionError,
  buildWs15Catalog,
  composeWs15Site,
  formatWs15CompositionErrors,
  validateWs15ForComposition
} from './index.mjs';

export const WS15_PREVIEW_MANIFEST_SCHEMA = 'launch-and-own/ws15-preview-manifest';
export const WS15_BUILD_MANIFEST_SCHEMA = 'launch-and-own/ws15-build-manifest';
export const WS15_PREVIEW_NOTICE = 'This is an offline WS15 preview, not an approved or deployed website.';
export const WS15_BUILD_NOTICE = 'WS15 static build output is not an approval or a deployed website.';
export const WS15_CLI_COMMANDS = Object.freeze(['validate', 'preview', 'build', 'catalog']);

const MAX_SPEC_BYTES = 64000;
const MAX_FORM_BYTES = 4096;

export const WS15_CLI_USAGE = Object.freeze({
  validate: 'node packages/site-spec/src/ws15-conversion/cli.mjs validate --input <spec.json> [--scope <scope>] [--contact-form <form.json>] [--origin https://example.com]',
  preview: 'node packages/site-spec/src/ws15-conversion/cli.mjs preview --input <spec.json> --out <new-dir> --scope <scope> [--contact-form <form.json>] [--origin https://example.com]',
  build: 'node packages/site-spec/src/ws15-conversion/cli.mjs build --input <spec.json> --out <new-dir> --scope <scope> [--contact-form <form.json>] [--origin https://example.com]',
  catalog: 'node packages/site-spec/src/ws15-conversion/cli.mjs catalog'
});

export class Ws15CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'Ws15CliError';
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
    if (!raw.startsWith('-')) throw new Ws15CliError('Unexpected argument: ' + raw, { showUsage: true, command });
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
      if (value.length === 0) throw new Ws15CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (!valueSet.has(flag)) throw new Ws15CliError('Unknown option: ' + flag, { showUsage: true, command });
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new Ws15CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws15CliError('Duplicate flag: ' + flag, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readJsonInput(filePath, maxBytes, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws15CliError('A --input path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws15CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws15CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw new Ws15CliError(label + ' JSON is too large (limit ' + maxBytes + ' bytes)');
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws15CliError('Invalid JSON in ' + label + ' file');
  }
}

function compositionFailure(command, error) {
  const errors = Array.isArray(error.errors) ? error.errors : [];
  return {
    schema: WS15_CLI_SCHEMA,
    version: WS15_CLI_VERSION,
    command,
    ok: false,
    code: typeof error.code === 'string' ? error.code : 'composition_failed',
    message: typeof error.message === 'string' ? error.message : 'WS15 composition failed',
    errors,
    formattedErrors: formatWs15CompositionErrors(errors)
  };
}

async function prepareOutputDirectory(out) {
  if (typeof out !== 'string' || out.trim().length === 0) {
    throw new Ws15CliError('A --out directory is required', { showUsage: true });
  }
  const root = resolve(out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws15CliError('Output directory already exists: ' + root + '. Choose a new --out path.');
    }
    if (error && error.code === 'ENOENT') throw new Ws15CliError('Parent directory does not exist for --out: ' + root);
    throw error;
  }
  return root;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new Ws15CliError('Refusing unsafe output path');
  }
}

async function writeComposedFiles(root, files) {
  for (const file of files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Ws15CliError('Refusing output outside --out');
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

async function writeJsonFile(root, fileName, value) {
  assertSafeLocalPath(fileName);
  await writeFile(join(root, fileName), JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
}

async function loadInputs(parsed) {
  if (typeof parsed.input !== 'string' || parsed.input.trim().length === 0) {
    throw new Ws15CliError('A --input site spec path is required', { showUsage: true });
  }
  const spec = await readJsonInput(parsed.input, MAX_SPEC_BYTES, 'site spec');
  const contactForm = parsed['contact-form'] !== undefined
    ? await readJsonInput(parsed['contact-form'], MAX_FORM_BYTES, 'contact form')
    : undefined;
  return { spec, contactForm };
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
    valueFlags: ['--input', '--scope', '--contact-form', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS15_CLI_USAGE.validate + '\n' };
  const { spec, contactForm } = await loadInputs(parsed);
  const validation = validateWs15ForComposition(spec, {
    ...(parsed.scope !== undefined ? { scopeKey: parsed.scope } : {}),
    ...(contactForm !== undefined ? { contactForm } : {}),
    ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
    requireScope: parsed.scope !== undefined
  });
  const v = validation.validation;
  const output = {
    schema: WS15_CLI_SCHEMA,
    version: WS15_CLI_VERSION,
    command: 'validate',
    ok: validation.ok,
    scopeProvided: validation.scopeKeyProvided,
    errors: validation.errors,
    formattedErrors: formatWs15CompositionErrors(validation.errors),
    summary: {
      mode: v?.mode ?? null,
      specVersion: v?.specVersion ?? null,
      layout: v?.normalized?.layout ?? null,
      preset: v?.normalized?.preset ?? null,
      colorMode: v?.normalized?.colorMode ?? null,
      density: v?.normalized?.density ?? null,
      moduleCount: Array.isArray(v?.modules) ? v.modules.length : 0,
      pageCount: Array.isArray(v?.pages) ? v.pages.length : 0,
      instancePlanBuilt: Boolean(v?.instancePlan),
      dependencySummary: validation.dependencies?.summary ?? null,
      contactFormState: validation.contactForm ? 'approved-adapter' : 'unavailable',
      origin: validation.origin,
      rendererCount: validation.rendererIds.length
    }
  };
  return { exitCode: validation.ok ? 0 : 1, output };
}

async function buildOrPreview(command, args) {
  const parsed = parseOptions(command, args, {
    valueFlags: ['--input', '--out', '--scope', '--contact-form', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS15_CLI_USAGE[command] + '\n' };
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new Ws15CliError('A --scope is required for ' + command, { showUsage: true, command });
  }
  const { spec, contactForm } = await loadInputs(parsed);
  let bundle;
  try {
    bundle = composeWs15Site(spec, {
      scopeKey: parsed.scope,
      ...(contactForm !== undefined ? { contactForm } : {}),
      ...(parsed.origin !== undefined ? { origin: parsed.origin } : {})
    });
  } catch (error) {
    if (error instanceof Ws15CompositionError) {
      return { exitCode: 1, output: compositionFailure(command, error) };
    }
    throw error;
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  await writeJsonFile(root, 'design-export.json', bundle.exportManifest);
  const manifestFile = command === 'preview' ? 'preview-manifest.json' : 'build-manifest.json';
  const manifestSchema = command === 'preview' ? WS15_PREVIEW_MANIFEST_SCHEMA : WS15_BUILD_MANIFEST_SCHEMA;
  const notice = command === 'preview' ? WS15_PREVIEW_NOTICE : WS15_BUILD_NOTICE;
  const manifest = {
    schema: manifestSchema,
    version: 1,
    mode: bundle.mode,
    notice,
    specDigest: bundle.exportManifest.specDigest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    contactFormState: bundle.ws15.contactFormState,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    files: bundle.files.map(fileSummary),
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
      schema: WS15_CLI_SCHEMA,
      version: WS15_CLI_VERSION,
      command,
      ok: true,
      mode: bundle.mode,
      contactFormState: bundle.ws15.contactFormState,
      outputDirectory: root,
      pageCount: bundle.renderResult.pages.length,
      fileCount: bundle.files.length,
      files: bundle.files.map(fileSummary),
      designExport: 'design-export.json',
      manifest: manifestFile,
      approvalDigest: bundle.exportManifest.approvalDigest,
      specDigest: bundle.exportManifest.specDigest,
      notice
    }
  };
}

async function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, { valueFlags: [] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS15_CLI_USAGE.catalog + '\n' };
  return {
    exitCode: 0,
    output: {
      schema: WS15_CLI_SCHEMA,
      version: WS15_CLI_VERSION,
      command: 'catalog',
      ok: true,
      catalog: buildWs15Catalog()
    }
  };
}

const HANDLERS = Object.freeze({
  validate: validateCommand,
  preview: args => buildOrPreview('preview', args),
  build: args => buildOrPreview('build', args),
  catalog: catalogCommand
});

function usageFor(command) {
  if (command && Object.hasOwn(WS15_CLI_USAGE, command)) return 'Usage: ' + WS15_CLI_USAGE[command];
  return [
    'Usage: node packages/site-spec/src/ws15-conversion/cli.mjs <command> [options]',
    '',
    ...WS15_CLI_COMMANDS.map(commandId =>
      '  ' + commandId.padEnd(9) + ' ' + WS15_CLI_USAGE[commandId].replace(/^node \S+ \S+ /, '')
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
  if (!WS15_CLI_COMMANDS.includes(command)) {
    io.stderr('WS15 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof Ws15CliError) {
      io.stderr('WS15 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    if (error instanceof Ws15CompositionError) {
      io.stdout(JSON.stringify(compositionFailure(command, error), null, 2) + '\n');
      return 1;
    }
    io.stderr('WS15 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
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
    process.stderr.write('WS15 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}
