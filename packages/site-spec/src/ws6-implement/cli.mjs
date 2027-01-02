#!/usr/bin/env node
// WS6 CLI adapter (Node-only, M2 hub #313, work thread #332).
//
// Commands: validate, preview, build, catalog. Uses existing repository
// conventions: JSON --input/--out flags, new output directories only (never
// overwrites), loopback-only preview server, deterministic JSON evidence, and
// no network for rendering. All rendering/validation logic stays in the pure
// modules; Node built-ins are confined to this thin adapter.

import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CLI_COMMANDS,
  CLI_SCHEMA,
  CLI_VERSION,
  COMPOSITION_SCHEMA,
  DEFAULT_RENDERER_IDS,
  WS6_CONTRACT,
  WS6_DEPENDENCIES,
  SiteCompositionError,
  buildCatalog,
  composeSite,
  formatCompositionErrors,
  validateForComposition
} from './index.mjs';

export const PREVIEW_MANIFEST_SCHEMA = 'launch-and-own/ws6-preview-manifest';
export const PREVIEW_MANIFEST_VERSION = 1;
export const BUILD_MANIFEST_SCHEMA = 'launch-and-own/ws6-build-manifest';
export const BUILD_MANIFEST_VERSION = 1;
export const PREVIEW_NOTICE = 'This is an offline site preview, not an approved or deployed website.';
export const BUILD_NOTICE = 'Static build output is not an approval or a deployed website.';

const MAX_SPEC_BYTES = 64000;
const MAX_FORM_BYTES = 4096;
const MAX_PREVIEW_FILE_BYTES = 262144;

export class CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'CliError';
    this.showUsage = showUsage;
    this.command = command;
  }
}

function usageFor(command) {
  if (command && Object.hasOwn(WS6_CONTRACT.cli.usage, command)) {
    return 'Usage: ' + WS6_CONTRACT.cli.usage[command];
  }
  return [
    'Usage: node packages/site-spec/src/ws6-implement/cli.mjs <command> [options]',
    '',
    ...CLI_COMMANDS.map(commandId =>
      '  ' + commandId.padEnd(9) + ' ' + WS6_CONTRACT.cli.usage[commandId].replace(/^node \S+ \S+ /, '')
    ),
    '',
    'Run a command with --help for its exact flags. Rendering is offline and needs no network.'
  ].join('\n');
}

function parseOptions(command, args, { valueFlags = [], booleanFlags = ['--help', '-h'] } = {}) {
  const result = { help: false };
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set(booleanFlags);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) {
      throw new CliError('Unexpected argument: ' + raw, { showUsage: true, command });
    }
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
    if (!valueSet.has(flag)) {
      throw new CliError('Unknown option: ' + flag, { showUsage: true, command });
    }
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

async function readJsonInput(filePath, maxBytes, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new CliError('A --' + (label === 'site spec' ? 'input' : 'contact-form') + ' path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new CliError(label + ' JSON is too large (limit ' + maxBytes + ' bytes)');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new CliError('Invalid JSON in ' + label + ' file');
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
    message: typeof error.message === 'string' ? error.message : 'Static composition failed',
    errors,
    formattedErrors: formatCompositionErrors(errors)
  };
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
        'Output directory already exists: ' + root +
        '. Choose a new --out path, or remove that folder if it is only a local preview.'
      );
    }
    if (error && error.code === 'ENOENT') {
      throw new CliError('Parent directory does not exist for --out: ' + root);
    }
    throw error;
  }
  return root;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new CliError('Refusing unsafe output path');
  }
}

async function writeComposedFiles(root, files) {
  for (const file of files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new CliError('Refusing output outside --out');
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

async function writeJsonFile(root, fileName, value) {
  assertSafeLocalPath(fileName);
  await writeFile(join(root, fileName), JSON.stringify(value, null, 2) + '\n', {
    encoding: 'utf8',
    flag: 'wx'
  });
}

async function loadSpecAndForm(parsed) {
  if (typeof parsed.input !== 'string' || parsed.input.trim().length === 0) {
    throw new CliError('A --input site spec path is required', { showUsage: true });
  }
  const spec = await readJsonInput(parsed.input, MAX_SPEC_BYTES, 'site spec');
  const contactForm = parsed['contact-form'] !== undefined
    ? await readJsonInput(parsed['contact-form'], MAX_FORM_BYTES, 'contact form')
    : undefined;
  return { spec, contactForm };
}

async function validateCommand(args) {
  const parsed = parseOptions('validate', args, {
    valueFlags: ['--input', '--scope', '--contact-form', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS6_CONTRACT.cli.usage.validate + '\n' };
  const { spec, contactForm } = await loadSpecAndForm(parsed);
  const validation = validateForComposition(spec, {
    ...(parsed.scope !== undefined ? { scopeKey: parsed.scope } : {}),
    ...(contactForm !== undefined ? { contactForm } : {}),
    ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
    requireScope: parsed.scope !== undefined
  });
  const v = validation.validation;
  const output = {
    schema: CLI_SCHEMA,
    version: CLI_VERSION,
    command: 'validate',
    ok: validation.ok,
    scopeProvided: validation.scopeKeyProvided,
    errors: validation.errors,
    formattedErrors: formatCompositionErrors(validation.errors),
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
      origin: validation.origin,
      rendererCount: validation.rendererIds.length
    }
  };
  return { exitCode: validation.ok ? 0 : 1, output };
}

async function previewCommand(args) {
  const parsed = parseOptions('preview', args, {
    valueFlags: ['--input', '--out', '--scope', '--contact-form', '--origin', '--port'],
    booleanFlags: ['--help', '-h', '--serve']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS6_CONTRACT.cli.usage.preview + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new CliError('A --out directory is required', { showUsage: true, command: 'preview' });
  }
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new CliError('A --scope is required for preview', { showUsage: true, command: 'preview' });
  }
  if (parsed.port !== undefined && !parsed.serve) {
    throw new CliError('--port requires --serve', { showUsage: true, command: 'preview' });
  }
  let port = 4173;
  if (parsed.port !== undefined) {
    port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new CliError('Port must be between 1 and 65535', { showUsage: true, command: 'preview' });
    }
  }
  const { spec, contactForm } = await loadSpecAndForm(parsed);
  let bundle;
  try {
    bundle = composeSite(spec, {
      scopeKey: parsed.scope,
      ...(contactForm !== undefined ? { contactForm } : {}),
      ...(parsed.origin !== undefined ? { origin: parsed.origin } : {})
    });
  } catch (error) {
    if (error instanceof SiteCompositionError) {
      return { exitCode: 1, output: compositionFailure('preview', error) };
    }
    throw error;
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  const manifest = {
    schema: PREVIEW_MANIFEST_SCHEMA,
    version: PREVIEW_MANIFEST_VERSION,
    mode: bundle.mode,
    notice: PREVIEW_NOTICE,
    specDigest: bundle.exportManifest.specDigest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    files: bundle.files.map(fileSummary),
    localAssets: {
      schema: bundle.localAssets.schema,
      version: bundle.localAssets.version,
      count: bundle.localAssets.count
    },
    seo: {
      origin: bundle.seo.origin,
      canonicalLinkEmitted: false,
      files: bundle.seo.files.map(file => ({
        path: file.path,
        localPath: file.localPath,
        sha256: file.sha256,
        bytes: file.bytes
      }))
    }
  };
  await writeJsonFile(root, 'preview-manifest.json', manifest);
  const output = {
    schema: CLI_SCHEMA,
    version: CLI_VERSION,
    command: 'preview',
    ok: true,
    mode: bundle.mode,
    outputDirectory: root,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    files: bundle.files.map(fileSummary),
    manifest: 'preview-manifest.json',
    notice: PREVIEW_NOTICE
  };
  if (parsed.serve) {
    const server = createPreviewServer({ directory: root });
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(port, '127.0.0.1', resolveListen);
    });
    output.serve = {
      url: 'http://127.0.0.1:' + port + '/',
      host: '127.0.0.1',
      port
    };
    output.previewNotice = 'Local preview server bound to 127.0.0.1; press Ctrl+C to stop.';
  }
  return { exitCode: 0, output };
}

async function buildCommand(args) {
  const parsed = parseOptions('build', args, {
    valueFlags: ['--input', '--out', '--scope', '--contact-form', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS6_CONTRACT.cli.usage.build + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new CliError('A --out directory is required', { showUsage: true, command: 'build' });
  }
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new CliError('A --scope is required for build', { showUsage: true, command: 'build' });
  }
  const { spec, contactForm } = await loadSpecAndForm(parsed);
  let bundle;
  try {
    bundle = composeSite(spec, {
      scopeKey: parsed.scope,
      ...(contactForm !== undefined ? { contactForm } : {}),
      ...(parsed.origin !== undefined ? { origin: parsed.origin } : {})
    });
  } catch (error) {
    if (error instanceof SiteCompositionError) {
      return { exitCode: 1, output: compositionFailure('build', error) };
    }
    throw error;
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  await writeJsonFile(root, 'design-export.json', bundle.exportManifest);
  const buildManifest = {
    schema: BUILD_MANIFEST_SCHEMA,
    version: BUILD_MANIFEST_VERSION,
    mode: bundle.mode,
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    notice: BUILD_NOTICE,
    contract: {
      composition: { schema: COMPOSITION_SCHEMA, version: bundle.version },
      dependencies: WS6_DEPENDENCIES
    },
    specDigest: bundle.exportManifest.specDigest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    files: bundle.files.map(fileSummary),
    designExport: 'design-export.json',
    seo: {
      origin: bundle.seo.origin,
      canonicalLinkEmitted: false,
      canonicalLinkPolicy: bundle.seo.canonicalLinkPolicy,
      notice: bundle.seo.notice,
      pages: bundle.seo.pages,
      sitemap: bundle.seo.sitemap,
      robots: bundle.seo.robots
    },
    localAssets: {
      schema: bundle.localAssets.schema,
      version: bundle.localAssets.version,
      contract: bundle.localAssets.contract,
      count: bundle.localAssets.count,
      items: bundle.localAssets.items
    },
    dependencies: {
      schema: bundle.dependencies.schema,
      version: bundle.dependencies.version,
      summary: bundle.dependencies.summary,
      modules: bundle.dependencies.modules
    },
    rendererIds: DEFAULT_RENDERER_IDS
  };
  await writeJsonFile(root, 'build-manifest.json', buildManifest);
  const output = {
    schema: CLI_SCHEMA,
    version: CLI_VERSION,
    command: 'build',
    ok: true,
    mode: bundle.mode,
    outputDirectory: root,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    files: bundle.files.map(fileSummary),
    designExport: 'design-export.json',
    buildManifest: 'build-manifest.json',
    approvalDigest: bundle.exportManifest.approvalDigest,
    specDigest: bundle.exportManifest.specDigest,
    notice: BUILD_NOTICE
  };
  return { exitCode: 0, output };
}

async function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, { valueFlags: [], booleanFlags: ['--help', '-h'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS6_CONTRACT.cli.usage.catalog + '\n' };
  const catalog = buildCatalog();
  return {
    exitCode: 0,
    output: {
      schema: CLI_SCHEMA,
      version: CLI_VERSION,
      command: 'catalog',
      ok: true,
      catalog
    }
  };
}

const HANDLERS = Object.freeze({
  validate: validateCommand,
  preview: previewCommand,
  build: buildCommand,
  catalog: catalogCommand
});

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
  if (!CLI_COMMANDS.includes(command)) {
    io.stderr('WS6 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof CliError) {
      io.stderr('WS6 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    if (error instanceof SiteCompositionError) {
      io.stdout(JSON.stringify(compositionFailure(command, error), null, 2) + '\n');
      return 1;
    }
    io.stderr('WS6 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    return 1;
  }
}

const PREVIEW_ROUTES = Object.freeze(new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/about/', 'about/index.html'],
  ['/about/index.html', 'about/index.html'],
  ['/services/', 'services/index.html'],
  ['/services/index.html', 'services/index.html'],
  ['/contact/', 'contact/index.html'],
  ['/contact/index.html', 'contact/index.html'],
  ['/site.css', 'site.css'],
  ['/sitemap.xml', 'sitemap.xml'],
  ['/robots.txt', 'robots.txt']
]));

export function createPreviewServer({ directory } = {}) {
  if (typeof directory !== 'string' || directory.trim().length === 0) {
    throw new Error('Preview directory is required');
  }
  const root = resolve(directory);
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end('Method not allowed');
      return;
    }
    let pathname;
    try {
      pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    } catch {
      res.writeHead(400);
      res.end('Invalid request');
      return;
    }
    const relativePath = PREVIEW_ROUTES.get(pathname);
    if (!relativePath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const filename = join(root, relativePath);
    try {
      const file = await lstat(filename);
      if (!file.isFile() || file.isSymbolicLink()) throw new Error('Unsafe preview file');
      const body = await readFile(filename, 'utf8');
      if (Buffer.byteLength(body, 'utf8') > MAX_PREVIEW_FILE_BYTES) throw new Error('Oversized preview file');
      const contentType = relativePath === 'site.css' ? 'text/css; charset=utf-8'
        : relativePath.endsWith('.html')
        ? 'text/html; charset=utf-8'
        : relativePath.endsWith('.xml')
          ? 'application/xml; charset=utf-8'
          : 'text/plain; charset=utf-8';
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(req.method === 'HEAD' ? '' : body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
}

function isDirectRun() {
  return Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
}

if (isDirectRun()) {
  runCli(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  }).catch(error => {
    process.stderr.write('WS6 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}
