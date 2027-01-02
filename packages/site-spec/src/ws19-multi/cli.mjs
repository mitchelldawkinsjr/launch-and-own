#!/usr/bin/env node
// WS19 CLI adapter (Node-only for M4 hub #313).
//
// Commands: validate, preview, build, catalog. Uses repository conventions:
// JSON --input/--out flags, new output directories only, loopback-only preview
// server, deterministic JSON evidence and no network for rendering. All
// composition/validation logic stays in the pure modules; Node built-ins are
// confined to this thin adapter.

import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  WS19_BUILD_NOTICE,
  WS19_EXPORT_NOTICE,
  WS19_LIMITS,
  WS19_PREVIEW_NOTICE,
  Ws19CompositionError,
  buildWs19Catalog,
  composeWs19Site,
  createWs19ExactPreview,
  formatWs19CompositionErrors,
  validateWs19ForComposition,
  verifyWs19ExactPreview
} from './index.mjs';

export const WS19_CLI_COMMANDS = Object.freeze(['validate', 'preview', 'build', 'catalog']);
export const WS19_PREVIEW_MANIFEST_SCHEMA = 'launch-and-own/ws19-preview-manifest';
export const WS19_PREVIEW_MANIFEST_VERSION = 1;
export const WS19_BUILD_MANIFEST_SCHEMA = 'launch-and-own/ws19-build-manifest';
export const WS19_BUILD_MANIFEST_VERSION = 1;
export const WS19_CLI_USAGE = Object.freeze({
  validate: 'node packages/site-spec/src/ws19-multi/cli.mjs validate --input <site.json> [--scope <scope>] [--contact-form <form.json>] [--origin <https-origin>]',
  preview: 'node packages/site-spec/src/ws19-multi/cli.mjs preview --input <site.json> --out <new-dir> --scope <scope> [--contact-form <form.json>] [--origin <https-origin>] [--serve] [--port <port>]',
  build: 'node packages/site-spec/src/ws19-multi/cli.mjs build --input <site.json> --out <new-dir> --scope <scope> [--contact-form <form.json>] [--origin <https-origin>]',
  catalog: 'node packages/site-spec/src/ws19-multi/cli.mjs catalog'
});

const MAX_FORM_BYTES = 4096;
const MAX_PREVIEW_FILE_BYTES = 262144;

export class Ws19CliError extends Error {
  constructor(message, { showUsage = false, command = null } = {}) {
    super(message);
    this.name = 'Ws19CliError';
    this.showUsage = showUsage;
    this.command = command;
  }
}

function usageFor(command) {
  if (command && Object.hasOwn(WS19_CLI_USAGE, command)) {
    return 'Usage: ' + WS19_CLI_USAGE[command];
  }
  return [
    'Usage: node packages/site-spec/src/ws19-multi/cli.mjs <command> [options]',
    '',
    ...WS19_CLI_COMMANDS.map(commandId =>
      '  ' + commandId.padEnd(9) + WS19_CLI_USAGE[commandId].replace(/^node \S+ \S+ /, '')
    ),
    '',
    'Rendering is offline and needs no network.'
  ].join('\n');
}

function parseOptions(command, args, { valueFlags = [], booleanFlags = ['--help', '-h'] } = {}) {
  const result = { help: false };
  const valueSet = new Set(valueFlags);
  const booleanSet = new Set(booleanFlags);
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index];
    if (!raw.startsWith('-')) {
      throw new Ws19CliError('Unexpected argument: ' + raw, { showUsage: true, command });
    }
    if (booleanSet.has(raw)) {
      if (raw === '--help' || raw === '-h') result.help = true;
      else {
        const key = raw.slice(2);
        if (Object.hasOwn(result, key)) throw new Ws19CliError('Duplicate flag: ' + raw, { showUsage: true, command });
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
      if (value.length === 0) throw new Ws19CliError('Missing value for ' + flag, { showUsage: true, command });
    }
    if (!valueSet.has(flag)) {
      throw new Ws19CliError('Unknown option: ' + flag, { showUsage: true, command });
    }
    if (value === undefined) {
      if (index + 1 >= args.length || args[index + 1].startsWith('--') || args[index + 1].length === 0) {
        throw new Ws19CliError('Missing value for ' + flag, { showUsage: true, command });
      }
      value = args[index + 1];
      index += 1;
    }
    const key = flag.slice(2);
    if (Object.hasOwn(result, key)) throw new Ws19CliError('Duplicate flag: ' + raw, { showUsage: true, command });
    result[key] = value;
  }
  return result;
}

async function readJsonInput(filePath, maxBytes, label) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Ws19CliError('A --' + (label === 'site document' ? 'input' : 'contact-form') + ' path is required', { showUsage: true });
  }
  let raw;
  try {
    raw = await readFile(resolve(filePath), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Ws19CliError('Cannot read ' + label + ' file: ' + filePath);
    throw new Ws19CliError('Cannot read ' + label + ' file');
  }
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new Ws19CliError(label + ' JSON is too large (limit ' + maxBytes + ' bytes)');
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Ws19CliError('Invalid JSON in ' + label + ' file');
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
    ...(file.pageId ? { pageId: file.pageId, pageType: file.pageType, urlPath: file.urlPath } : {})
  };
}

function compositionFailure(command, error) {
  const errors = Array.isArray(error.errors) ? error.errors : [];
  return {
    schema: 'launch-and-own/ws19-cli',
    version: 1,
    command,
    ok: false,
    code: typeof error.code === 'string' ? error.code : 'composition_failed',
    message: typeof error.message === 'string' ? error.message : 'WS19 composition failed',
    errors,
    formattedErrors: formatWs19CompositionErrors(errors)
  };
}

async function prepareOutputDirectory(out) {
  if (typeof out !== 'string' || out.trim().length === 0) {
    throw new Ws19CliError('A --out directory is required', { showUsage: true });
  }
  const root = resolve(out);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws19CliError(
        'Output directory already exists: ' + root +
        '. Choose a new --out path, or remove that folder if it is only a local preview.'
      );
    }
    if (error && error.code === 'ENOENT') {
      throw new Ws19CliError('Parent directory does not exist for --out: ' + root);
    }
    throw error;
  }
  return root;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.startsWith('/') ||
    localPath.includes('\\') || localPath.split('/').includes('..') || localPath.split('/').includes('')) {
    throw new Ws19CliError('Refusing unsafe output path');
  }
}

async function writeComposedFiles(root, files) {
  for (const file of files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    const rel = relative(root, destination);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Ws19CliError('Refusing output outside --out');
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
    throw new Ws19CliError('A --input site document path is required', { showUsage: true });
  }
  const spec = await readJsonInput(parsed.input, WS19_LIMITS.maxSpecJsonBytes, 'site document');
  const contactForm = parsed['contact-form'] !== undefined
    ? await readJsonInput(parsed['contact-form'], MAX_FORM_BYTES, 'contact form')
    : undefined;
  return { spec, contactForm };
}

async function validateCommand(args) {
  const parsed = parseOptions('validate', args, {
    valueFlags: ['--input', '--scope', '--contact-form', '--origin']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS19_CLI_USAGE.validate + '\n' };
  const { spec, contactForm } = await loadSpecAndForm(parsed);
  const validation = validateWs19ForComposition(spec, {
    ...(parsed.scope !== undefined ? { scopeKey: parsed.scope } : {}),
    ...(contactForm !== undefined ? { contactForm } : {}),
    ...(parsed.origin !== undefined ? { origin: parsed.origin } : {}),
    requireScope: parsed.scope !== undefined
  });
  const output = {
    schema: 'launch-and-own/ws19-cli',
    version: 1,
    command: 'validate',
    ok: validation.ok,
    scopeProvided: validation.scopeKeyProvided,
    errors: validation.errors,
    formattedErrors: formatWs19CompositionErrors(validation.errors),
    summary: {
      ...validation.validation.summary,
      origin: validation.origin,
      mode: validation.validation.normalized ? 'typed-validated' : 'invalid'
    }
  };
  return { exitCode: validation.ok ? 0 : 1, output };
}

function buildRouteMap(bundle) {
  const map = new Map();
  for (const file of bundle.files) {
    if (file.kind === 'page') {
      const route = bundle.routes.find(entry => entry.pageId === file.pageId);
      map.set(file.urlPath, file.localPath);
      for (const alias of route?.urlAliases ?? []) map.set(alias, file.localPath);
    } else if (file.kind === 'stylesheet' && file.localPath === 'site.css') {
      map.set('/site.css', file.localPath);
    } else if (file.kind === 'seo-sitemap') {
      map.set('/sitemap.xml', file.localPath);
    } else if (file.kind === 'seo-robots') {
      map.set('/robots.txt', file.localPath);
    }
  }
  return map;
}

async function previewCommand(args) {
  const parsed = parseOptions('preview', args, {
    valueFlags: ['--input', '--out', '--scope', '--contact-form', '--origin', '--port'],
    booleanFlags: ['--help', '-h', '--serve']
  });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS19_CLI_USAGE.preview + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new Ws19CliError('A --out directory is required', { showUsage: true, command: 'preview' });
  }
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new Ws19CliError('A --scope is required for preview', { showUsage: true, command: 'preview' });
  }
  if (parsed.port !== undefined && !parsed.serve) {
    throw new Ws19CliError('--port requires --serve', { showUsage: true, command: 'preview' });
  }
  let port = 4173;
  if (parsed.port !== undefined) {
    port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Ws19CliError('Port must be between 1 and 65535', { showUsage: true, command: 'preview' });
    }
  }
  const { spec, contactForm } = await loadSpecAndForm(parsed);
  let bundle;
  try {
    bundle = composeWs19Site(spec, {
      scopeKey: parsed.scope,
      ...(contactForm !== undefined ? { contactForm } : {}),
      ...(parsed.origin !== undefined ? { origin: parsed.origin } : {})
    });
  } catch (error) {
    if (error instanceof Ws19CompositionError) {
      return { exitCode: 1, output: compositionFailure('preview', error) };
    }
    throw error;
  }
  const previewCheck = verifyWs19ExactPreview(bundle.preview, bundle);
  if (!previewCheck.ok) {
    return { exitCode: 1, output: compositionFailure('preview', new Ws19CompositionError('preview_verification_failed', 'Exact preview verification failed', previewCheck.errors)) };
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  const manifest = {
    schema: WS19_PREVIEW_MANIFEST_SCHEMA,
    version: WS19_PREVIEW_MANIFEST_VERSION,
    mode: bundle.mode,
    notice: WS19_PREVIEW_NOTICE,
    exact: true,
    specDigest: bundle.exportManifest.specDigest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    previewDigest: bundle.preview.digest,
    pageCount: bundle.preview.pageCount,
    fileCount: bundle.preview.fileCount,
    files: bundle.files.map(fileSummary),
    pages: bundle.preview.pages.map(page => ({
      pageId: page.pageId,
      pageType: page.pageType,
      urlPath: page.urlPath,
      path: page.path,
      localPath: page.localPath,
      sha256: page.sha256,
      bytes: page.bytes
    })),
    routes: bundle.routes.map(route => ({
      pageId: route.pageId,
      pageType: route.pageType,
      urlPath: route.urlPath,
      filePath: route.filePath
    })),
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
    schema: 'launch-and-own/ws19-cli',
    version: 1,
    command: 'preview',
    ok: true,
    mode: bundle.mode,
    exact: true,
    outputDirectory: root,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    previewDigest: bundle.preview.digest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    files: bundle.files.map(fileSummary),
    manifest: 'preview-manifest.json',
    notice: WS19_PREVIEW_NOTICE
  };
  if (parsed.serve) {
    const server = createWs19PreviewServer({
      directory: root,
      routeMap: buildRouteMap(bundle)
    });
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
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS19_CLI_USAGE.build + '\n' };
  if (typeof parsed.out !== 'string' || parsed.out.trim().length === 0) {
    throw new Ws19CliError('A --out directory is required', { showUsage: true, command: 'build' });
  }
  if (typeof parsed.scope !== 'string' || parsed.scope.trim().length === 0) {
    throw new Ws19CliError('A --scope is required for build', { showUsage: true, command: 'build' });
  }
  const { spec, contactForm } = await loadSpecAndForm(parsed);
  let bundle;
  try {
    bundle = composeWs19Site(spec, {
      scopeKey: parsed.scope,
      ...(contactForm !== undefined ? { contactForm } : {}),
      ...(parsed.origin !== undefined ? { origin: parsed.origin } : {})
    });
  } catch (error) {
    if (error instanceof Ws19CompositionError) {
      return { exitCode: 1, output: compositionFailure('build', error) };
    }
    throw error;
  }
  const root = await prepareOutputDirectory(parsed.out);
  await writeComposedFiles(root, bundle.files);
  await writeJsonFile(root, 'design-export.json', bundle.exportManifest);
  const buildManifest = {
    schema: WS19_BUILD_MANIFEST_SCHEMA,
    version: WS19_BUILD_MANIFEST_VERSION,
    mode: bundle.mode,
    preset: bundle.preset,
    colorMode: bundle.colorMode,
    density: bundle.density,
    notice: WS19_BUILD_NOTICE,
    specDigest: bundle.exportManifest.specDigest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    previewDigest: bundle.preview.digest,
    routeCount: bundle.routes.length,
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
    summary: bundle.summary
  };
  await writeJsonFile(root, 'build-manifest.json', buildManifest);
  const output = {
    schema: 'launch-and-own/ws19-cli',
    version: 1,
    command: 'build',
    ok: true,
    mode: bundle.mode,
    outputDirectory: root,
    pageCount: bundle.renderResult.pages.length,
    fileCount: bundle.files.length,
    files: bundle.files.map(fileSummary),
    designExport: 'design-export.json',
    buildManifest: 'build-manifest.json',
    previewDigest: bundle.preview.digest,
    approvalDigest: bundle.exportManifest.approvalDigest,
    specDigest: bundle.exportManifest.specDigest,
    notice: WS19_BUILD_NOTICE
  };
  return { exitCode: 0, output };
}

async function catalogCommand(args) {
  const parsed = parseOptions('catalog', args, { valueFlags: [], booleanFlags: ['--help', '-h'] });
  if (parsed.help) return { exitCode: 0, text: 'Usage: ' + WS19_CLI_USAGE.catalog + '\n' };
  return {
    exitCode: 0,
    output: {
      schema: 'launch-and-own/ws19-cli',
      version: 1,
      command: 'catalog',
      ok: true,
      notice: WS19_EXPORT_NOTICE,
      catalog: buildWs19Catalog()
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
  if (!WS19_CLI_COMMANDS.includes(command)) {
    io.stderr('WS19 CLI error: Unknown command: ' + command + '\n' + usageFor(null) + '\n');
    return 2;
  }
  try {
    const result = await HANDLERS[command](args.slice(1));
    if (typeof result.text === 'string') io.stdout(result.text);
    else if (result.output !== undefined) io.stdout(JSON.stringify(result.output, null, 2) + '\n');
    return result.exitCode;
  } catch (error) {
    if (error instanceof Ws19CliError) {
      io.stderr('WS19 CLI error: ' + error.message + '\n' +
        (error.showUsage ? usageFor(error.command ?? command) + '\n' : ''));
      return 2;
    }
    if (error instanceof Ws19CompositionError) {
      io.stdout(JSON.stringify(compositionFailure(command, error), null, 2) + '\n');
      return 1;
    }
    io.stderr('WS19 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    return 1;
  }
}

export function createWs19PreviewServer({ directory, routeMap } = {}) {
  if (typeof directory !== 'string' || directory.trim().length === 0) {
    throw new Error('Preview directory is required');
  }
  const root = resolve(directory);
  const routes = routeMap instanceof Map ? routeMap : new Map(Object.entries(routeMap ?? {}));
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
    const relativePath = routes.get(pathname);
    if (!relativePath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const filename = join(root, relativePath);
    try {
      const rel = relative(root, filename);
      if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Unsafe preview path');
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
    process.stderr.write('WS19 CLI error: ' + (error && typeof error.message === 'string' ? error.message : 'Unknown error') + '\n');
    process.exitCode = 1;
  });
}
