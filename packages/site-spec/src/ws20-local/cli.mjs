#!/usr/bin/env node
// WS20 CLI adapter (Node-only, M4 hub #313).
//
// Commands: catalog, registry, config, validate, preview (optionally --serve
// on 127.0.0.1). Offline deterministic JSON evidence and exact local files.
// All pure logic lives in the index entry point.

import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS20_CLI_SCHEMA,
  WS20_CLI_VERSION,
  WS20_EXPORT_NOTICE,
  WS20_LIMITS,
  WS20_PREVIEW_NOTICE,
  WS20_SECURITY_POLICY,
  Ws20LocalError,
  buildWs20Catalog,
  buildWs20PreviewConfig,
  buildWs20PreviewRouteMap,
  buildWs20Registry,
  buildWs20Snapshots,
  WS20_SNAPSHOT_FILES,
  composeWs20Preview,
  formatWs20Errors,
  validateWs20SiteInput
} from './index.mjs';

export const WS20_CLI_COMMANDS = Object.freeze(['catalog', 'registry', 'config', 'validate', 'preview', 'snapshots']);

export const WS20_CLI_USAGE = Object.freeze({
  catalog: 'node packages/site-spec/src/ws20-local/cli.mjs catalog [--out <new-file>]',
  registry: 'node packages/site-spec/src/ws20-local/cli.mjs registry [--out <new-file>]',
  config: 'node packages/site-spec/src/ws20-local/cli.mjs config [--out <new-file>]',
  validate: 'node packages/site-spec/src/ws20-local/cli.mjs validate --input <spec.json> [--kind industry|site] [--scope <scope>] [--origin https://example.com] [brand flags]',
  preview: 'node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir> [--input <spec.json> --kind industry|site --id <id> --scope <scope> --origin https://example.com] [--serve] [--port <port>] [brand flags]',
  snapshots: 'node packages/site-spec/src/ws20-local/cli.mjs snapshots --out <new-dir>'
});

const BRAND_FLAGS = Object.freeze([
  'preset', 'color-mode', 'density', 'brand-name', 'brand-accent', 'brand-accent-foreground', 'brand-focus-ring'
]);

export class Ws20CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'Ws20CliError';
    this.showUsage = showUsage;
    this.command = command;
  }
}

function usageFor(command) {
  if (command && Object.hasOwn(WS20_CLI_USAGE, command)) return 'Usage: ' + WS20_CLI_USAGE[command];
  return [
    'Usage: node packages/site-spec/src/ws20-local/cli.mjs <command> [options]',
    '',
    ...WS20_CLI_COMMANDS.map(id =>
      '  ' + id.padEnd(9) + WS20_CLI_USAGE[id].replace(/^node \S+ \S+ /, '')
    ),
    '',
    'Local-only preview: no arbitrary executable content and no paid or live services.'
  ].join('\n');
}

function parseOptions(command, args, { valueFlags = [], booleanFlags = ['--help', '-h'] } = {}) {
  const result = { help: false };
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set(booleanFlags);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (typeof raw !== 'string' || !raw.startsWith('-')) {
      throw new Ws20CliError('Unexpected argument: ' + String(raw), { showUsage: true, command });
    }
    if (booleanSet.has(raw)) {
      if (raw === '--help' || raw === '-h') result.help = true;
      else {
        const key = raw.slice(2);
        if (Object.hasOwn(result, key)) throw new Ws20CliError('Duplicate flag: ' + raw, { showUsage: true, command });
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
      if (value.length === 0) throw new Ws20CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (!valueSet.has(flag)) {
      throw new Ws20CliError('Unknown option: ' + flag, { showUsage: true, command });
    }
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new Ws20CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws20CliError('Duplicate flag: ' + raw, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readJsonInput(filePath, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws20CliError('A --input path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws20CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws20CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > WS20_LIMITS.maxInputBytes) {
    throw new Ws20CliError(label + ' JSON is too large (limit ' + WS20_LIMITS.maxInputBytes + ' bytes)');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws20CliError('Invalid JSON in ' + label + ' file');
  }
}

async function writeNewJson(out, value) {
  if (typeof out !== 'string' || out.trim().length === 0) throw new Ws20CliError('An --out path is required');
  const target = resolve(out);
  try {
    await mkdir(dirname(target), { recursive: false });
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw new Ws20CliError('Cannot create parent directory for --out');
  }
  try {
    await writeFile(target, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new Ws20CliError('Output file already exists: ' + target);
    throw new Ws20CliError('Cannot write output file: ' + target);
  }
  return target;
}

function brandControlsFromFlags(parsed) {
  const has = value => typeof parsed[value] === 'string' && parsed[value].length > 0;
  const branding = {};
  if (has('brand-name')) branding.name = parsed['brand-name'];
  if (has('brand-accent')) branding.accent = parsed['brand-accent'];
  if (has('brand-accent-foreground')) branding.accentForeground = parsed['brand-accent-foreground'];
  if (has('brand-focus-ring')) branding.focusRing = parsed['brand-focus-ring'];
  if (!has('preset') && !has('color-mode') && !has('density') && Object.keys(branding).length === 0) {
    return undefined;
  }
  return {
    ...(has('preset') ? { preset: parsed.preset } : {}),
    ...(has('color-mode') ? { colorMode: parsed['color-mode'] } : {}),
    ...(has('density') ? { density: parsed.density } : {}),
    ...(Object.keys(branding).length > 0 ? { branding } : {})
  };
}

function failure(command, error) {
  const errors = Array.isArray(error?.errors) ? error.errors : [];
  return {
    schema: WS20_CLI_SCHEMA,
    version: WS20_CLI_VERSION,
    command,
    ok: false,
    code: typeof error?.code === 'string' ? error.code : 'cli_error',
    message: typeof error?.message === 'string' ? error.message : 'WS20 CLI command failed',
    errors,
    formattedErrors: errors.length > 0 ? formatWs20Errors(errors) : ''
  };
}

function output(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

async function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, { valueFlags: ['--out'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS20_CLI_USAGE.catalog + '\n' };
  const catalog = buildWs20Catalog();
  const result = {
    schema: WS20_CLI_SCHEMA,
    version: WS20_CLI_VERSION,
    command: 'catalog',
    ok: true,
    notice: WS20_EXPORT_NOTICE,
    catalog
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, catalog);
  return { exitCode: 0, output: result };
}

async function registryCommand(args) {
  const parsed = parseOptions('registry', args, { valueFlags: ['--out'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS20_CLI_USAGE.registry + '\n' };
  const registry = buildWs20Registry();
  const result = {
    schema: WS20_CLI_SCHEMA,
    version: WS20_CLI_VERSION,
    command: 'registry',
    ok: true,
    notice: WS20_EXPORT_NOTICE,
    registry
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, registry);
  return { exitCode: 0, output: result };
}

async function configCommand(args) {
  const parsed = parseOptions('config', args, { valueFlags: ['--out'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS20_CLI_USAGE.config + '\n' };
  const config = buildWs20PreviewConfig();
  const result = {
    schema: WS20_CLI_SCHEMA,
    version: WS20_CLI_VERSION,
    command: 'config',
    ok: true,
    notice: WS20_EXPORT_NOTICE,
    config
  };
  if (parsed.out !== undefined) result.writtenTo = await writeNewJson(parsed.out, config);
  return { exitCode: 0, output: result };
}

async function validateCommand(args) {
  const parsed = parseOptions('validate', args, {
    valueFlags: ['--input', '--kind', '--scope', '--origin', ...BRAND_FLAGS.map(flag => '--' + flag)]
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS20_CLI_USAGE.validate + '\n' };
  if (typeof parsed.input !== 'string' || parsed.input.trim().length === 0) {
    throw new Ws20CliError('A --input spec path is required', { showUsage: true, command: 'validate' });
  }
  const spec = await readJsonInput(parsed.input, 'site spec');
  const brandControls = brandControlsFromFlags(parsed);
  const result = validateWs20SiteInput(spec, {
    ...(parsed.kind !== undefined ? { kind: parsed.kind } : {}),
    ...(parsed.scope !== undefined ? { scopeKey: parsed.scope } : {}),
    ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
    ...(brandControls !== undefined ? { brandControls } : {})
  });
  const outputValue = {
    schema: WS20_CLI_SCHEMA,
    version: WS20_CLI_VERSION,
    command: 'validate',
    ok: result.ok,
    notice: WS20_EXPORT_NOTICE,
    kind: result.kind,
    layout: result.layout,
    preset: result.preset,
    colorMode: result.colorMode,
    density: result.density,
    branding: result.branding,
    brandName: result.brandName,
    contrastPasses: result.contrastPasses,
    moduleCount: result.moduleCount,
    pageCount: result.pageCount,
    routeCount: result.routeCount,
    usedModules: result.usedModules,
    origin: result.origin,
    controlsApplied: result.controlsApplied,
    dependencies: result.dependencies,
    errors: result.errors,
    formattedErrors: result.formattedErrors
  };
  return { exitCode: result.ok ? 0 : 1, output: outputValue };
}

async function prepareOutputDirectory(out) {
  if (typeof out !== 'string' || out.trim().length === 0) {
    throw new Ws20CliError('A --out directory is required', { showUsage: true, command: 'preview' });
  }
  const root = resolve(out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws20CliError(
        'Output directory already exists: ' + root +
        '. Choose a new --out path, or remove that folder if it is only a local preview.'
      );
    }
    if (error && error.code === 'ENOENT') {
      throw new Ws20CliError('Parent directory does not exist for --out: ' + root);
    }
    throw error;
  }
  return root;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.includes('\0') || localPath.includes('..') ||
    localPath.split('/').includes('') || localPath.split('/').includes('.')) {
    throw new Ws20CliError('Refusing unsafe output path');
  }
}

async function writeBundleFiles(root, files) {
  for (const file of files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Ws20CliError('Refusing output outside --out');
    if (file.localPath.includes('/')) await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
  }
}

function fileSummary(file) {
  return {
    localPath: file.localPath,
    kind: file.kind,
    contentType: file.contentType,
    sha256: file.sha256,
    bytes: file.bytes,
    ...(file.siteId ? { siteId: file.siteId } : {}),
    ...(file.moduleId ? { moduleId: file.moduleId, preset: file.preset, caseId: file.caseId } : {})
  };
}

async function previewCommand(args) {
  const parsed = parseOptions('preview', args, {
    valueFlags: ['--out', '--input', '--kind', '--id', '--scope', '--origin', '--port', ...BRAND_FLAGS.map(flag => '--' + flag)],
    booleanFlags: ['--help', '-h', '--serve']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS20_CLI_USAGE.preview + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new Ws20CliError('A --out directory is required', { showUsage: true, command: 'preview' });
  }
  if (parsed.port !== undefined && !parsed.serve) {
    throw new Ws20CliError('--port requires --serve', { showUsage: true, command: 'preview' });
  }
  let port = 4173;
  if (parsed.port !== undefined) {
    port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Ws20CliError('Port must be between 1 and 65535', { showUsage: true, command: 'preview' });
    }
  }
  const brandControls = brandControlsFromFlags(parsed);
  const custom = parsed.input !== undefined;
  if (custom) {
    if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
      throw new Ws20CliError('--input preview requires --scope <opaque-scope>', { showUsage: true, command: 'preview' });
    }
  } else {
    if (brandControls !== undefined) {
      throw new Ws20CliError('Brand control flags require --input <spec.json>', { showUsage: true, command: 'preview' });
    }
    if (parsed.id !== undefined || parsed.kind !== undefined) {
      throw new Ws20CliError('--id and --kind require --input <spec.json>', { showUsage: true, command: 'preview' });
    }
  }
  let bundle;
  try {
    if (custom) {
      const spec = await readJsonInput(parsed.input, 'site spec');
      bundle = composeWs20Preview({
        sites: [{
          id: parsed.id === undefined ? 'custom-preview' : parsed.id,
          ...(parsed.kind !== undefined ? { kind: parsed.kind } : {}),
          spec,
          scopeKey: parsed.scope,
          ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
          ...(brandControls !== undefined ? { brandControls } : {})
        }]
      });
    } else {
      bundle = composeWs20Preview();
    }
  } catch (error) {
    if (error instanceof Ws20LocalError) {
      return { exitCode: 1, output: failure('preview', error) };
    }
    throw error;
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeBundleFiles(root, bundle.files);
  const result = {
    schema: WS20_CLI_SCHEMA,
    version: WS20_CLI_VERSION,
    command: 'preview',
    ok: true,
    exact: true,
    mode: custom ? 'custom' : 'bundled',
    notice: WS20_PREVIEW_NOTICE,
    outputDirectory: root,
    index: 'index.html',
    config: 'preview-config.json',
    registry: 'registry.json',
    configDigest: bundle.config.configDigest,
    catalogDigest: bundle.catalog.catalogDigest,
    registryDigest: bundle.summary.registryDigest,
    previewDigest: bundle.previewDigest,
    siteCount: bundle.summary.siteCount,
    pageCount: bundle.summary.pageCount,
    routeCount: bundle.summary.routeCount,
    fileCount: bundle.summary.fileCount,
    modulePreviewCount: bundle.summary.modulePreviewCount,
    modulePreviewCaseCount: bundle.summary.modulePreviewCaseCount,
    sites: bundle.config.sites.map(site => ({
      id: site.id,
      kind: site.kind,
      layout: site.layout,
      preset: site.appearance.preset,
      colorMode: site.appearance.colorMode,
      density: site.appearance.density,
      brandName: site.appearance.brandName,
      pageCount: site.pageCount,
      routeCount: site.routeCount,
      specDigest: site.specDigest,
      approvalDigest: site.approvalDigest,
      previewDigest: site.previewDigest
    })),
    files: bundle.files.map(fileSummary)
  };
  if (parsed.serve) {
    const server = createWs20PreviewServer({
      directory: root,
      routeMap: buildWs20PreviewRouteMap(bundle)
    });
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(port, '127.0.0.1', resolveListen);
    });
    result.serve = {
      url: 'http://127.0.0.1:' + port + '/',
      host: '127.0.0.1',
      port
    };
    result.previewNotice = 'Local preview server bound to 127.0.0.1 only; press Ctrl+C to stop.';
  }
  return { exitCode: 0, output: result };
}


async function snapshotsCommand(args) {
  const parsed = parseOptions('snapshots', args, { valueFlags: ['--out'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS20_CLI_USAGE.snapshots + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new Ws20CliError('A --out directory is required', { showUsage: true, command: 'snapshots' });
  }
  const root = await prepareOutputDirectory(parsed.out);
  const snapshots = buildWs20Snapshots();
  const entries = [
    [WS20_SNAPSHOT_FILES.registry, snapshots.registry],
    [WS20_SNAPSHOT_FILES.catalogSummary, snapshots.catalogSummary],
    [WS20_SNAPSHOT_FILES.previewConfig, snapshots.previewConfig],
    [WS20_SNAPSHOT_FILES.modulePreviews, snapshots.modulePreviews],
    [WS20_SNAPSHOT_FILES.previewFiles, snapshots.previewFiles]
  ];
  const written = [];
  for (const [name, value] of entries) {
    const target = join(root, name);
    await writeFile(target, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    written.push({ name, bytes: Buffer.byteLength(JSON.stringify(value, null, 2) + '\n', 'utf8') });
  }
  return {
    exitCode: 0,
    output: {
      schema: WS20_CLI_SCHEMA,
      version: WS20_CLI_VERSION,
      command: 'snapshots',
      ok: true,
      notice: WS20_EXPORT_NOTICE,
      outputDirectory: root,
      files: written
    }
  };
}

const HANDLERS = Object.freeze({
  catalog: catalogCommand,
  registry: registryCommand,
  config: configCommand,
  validate: validateCommand,
  preview: previewCommand,
  snapshots: snapshotsCommand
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
  if (!WS20_CLI_COMMANDS.includes(command)) {
    io.stderr('WS20 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof Ws20CliError) {
      io.stderr('WS20 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    if (error instanceof Ws20LocalError) {
      io.stdout(JSON.stringify(failure(command, error), null, 2) + '\n');
      return 1;
    }
    io.stderr('WS20 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    return 1;
  }
}

function contentTypeFor(localPath) {
  if (localPath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (localPath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (localPath.endsWith('.xml')) return 'application/xml; charset=utf-8';
  if (localPath.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

export function createWs20PreviewServer({ directory, routeMap } = {}) {
  if (typeof directory !== 'string' || directory.trim().length === 0) {
    throw new Ws20CliError('Preview directory is required');
  }
  const root = resolve(directory);
  const routes = routeMap instanceof Map ? routeMap : new Map(Object.entries(routeMap ?? {}));
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', 'default-src \'none\'; style-src \'self\' \'unsafe-inline\'; frame-ancestors \'none\'; base-uri \'none\'; form-action \'none\'');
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
    const relativePath = routes.get(pathname);
    if (!relativePath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (relativePath.startsWith('/') || relativePath.includes('..') || relativePath.includes('\\')) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (relativePath.startsWith('sites/')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    }
    const filename = join(root, relativePath);
    try {
      const rel = relative(root, filename);
      if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Unsafe preview path');
      const file = await lstat(filename);
      if (!file.isFile() || file.isSymbolicLink()) throw new Error('Unsafe preview file');
      const body = await readFile(filename, 'utf8');
      if (Buffer.byteLength(body, 'utf8') > WS20_LIMITS.maxPreviewFileBytes) throw new Error('Oversized preview file');
      res.writeHead(200, { 'Content-Type': contentTypeFor(relativePath) });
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
    process.stderr.write('WS20 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}

export { WS20_SECURITY_POLICY };
