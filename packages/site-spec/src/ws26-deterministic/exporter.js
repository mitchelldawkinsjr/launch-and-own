// WS26 Node-only local preview writer, directory verifier and loopback preview
// adapter. No network fetch, provider call or publication exists here. Local
// preview files are written to a brand-new directory only (exclusive create)
// and are never treated as owner approval or publication. Loopback serving binds
// 127.0.0.1 only and answers from the verified in-memory preview, not from disk
// (fixed route map, no-store/nosniff/CSP headers as in WS6).

import { createServer } from 'node:http';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  WS26_DIRECTORY_VERIFICATION_SCHEMA,
  WS26_DIRECTORY_VERIFICATION_VERSION,
  WS26_ERROR_CODES as EC,
  WS26_LOCAL_PREVIEW_NOTICE,
  WS26_PREVIEW_MANIFEST_FILE
} from './contract.js';
import {
  generateExactPreview,
  verifyExactPreview
} from './generate.js';
import {
  formatWs26Errors,
  makeWs26Error,
  Ws26Error
} from './errors.js';
import { containsFunction, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const WRITE_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'outputDirectory']);
const VERIFY_DIRECTORY_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'directory']);
const SERVE_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'port']);
const CONTENT_TYPES = Object.freeze({ css: 'text/css', html: 'text/html', xml: 'application/xml', txt: 'text/plain' });
const SAFE_LOCAL_PATH =/^(?:[a-z0-9-]+\/)*[a-z0-9][a-z0-9._-]*$/;

function readOptions(options, allowed, label) {
  if (!isPlainObject(options)) {
    throw new Ws26Error('invalid_options', label + ' options must be a plain object');
  }
  for (const key of Object.keys(options)) {
    if (FORBIDDEN_KEYS.has(key) || !allowed.includes(key)) {
      throw new Ws26Error('unknown_option', 'Unknown ' + label + ' option');
    }
  }
  if (containsFunction(options)) {
    throw new Ws26Error('callback_not_accepted',
      'Structured data only; callback-like values are not accepted');
  }
  return options;
}

function assertSafeLocalPath(localPath) {
  if (typeof localPath !== 'string' || localPath.length === 0 || localPath.length > 200 ||
    localPath.startsWith('/') || localPath.includes('\\') || localPath.includes('\0') ||
    localPath.includes('%') || !SAFE_LOCAL_PATH.test(localPath)) {
    throw new Ws26Error(EC.unsafePath, 'Refusing unsafe preview output path', [
      makeWs26Error({ code: EC.unsafePath, path: 'files', message: 'Unsafe preview output path' })
    ]);
  }
}

function assertInsideRoot(root, destination) {
  const rel = relative(root, destination);
  if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Ws26Error(EC.unsafePath, 'Refusing output outside preview directory', [
      makeWs26Error({ code: EC.unsafePath, path: 'files', message: 'Output path escapes preview directory' })
    ]);
  }
}

export async function writeLocalPreviewDirectory(options = {}) {
  const opts = readOptions(options, WRITE_KEYS, 'writeLocalPreviewDirectory');
  const outputDirectory = opts.outputDirectory;
  if (typeof outputDirectory !== 'string' || outputDirectory.trim().length === 0) {
    throw new Ws26Error(EC.outputRequired, 'A new output directory is required', [
      makeWs26Error({ code: EC.outputRequired, path: 'outputDirectory', message: 'A new output directory is required' })
    ]);
  }
  // Validate and compose before creating any output directory.
  const preview = generateExactPreview({
    host: opts.host,
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson
  });
  const root = resolve(outputDirectory);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws26Error(EC.outputExists,
        'Output directory already exists: ' + root +
        '. Choose a new output path, or remove that folder if it is only a local preview.', [
          makeWs26Error({ code: EC.outputExists, path: 'outputDirectory', message: 'Output directory already exists' })
        ]);
    }
    if (error && error.code === 'ENOENT') {
      throw new Ws26Error(EC.outputParentMissing,
        'Parent directory does not exist for the preview output path', [
          makeWs26Error({ code: EC.outputParentMissing, path: 'outputDirectory', message: 'Parent directory does not exist' })
        ]);
    }
    throw new Ws26Error(EC.outputWriteFailed, 'Could not create the preview output directory', [
      makeWs26Error({ code: EC.outputWriteFailed, path: 'outputDirectory', message: 'Could not create output directory' })
    ]);
  }
  for (const file of preview.files) {
    assertSafeLocalPath(file.localPath);
    const destination = join(root, file.localPath);
    assertInsideRoot(root, destination);
    if (file.localPath.includes('/')) {
      await mkdir(dirname(destination), { recursive: true });
      assertInsideRoot(root, dirname(destination));
    }
    try {
      await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
    } catch {
      throw new Ws26Error(EC.outputWriteFailed, 'Could not write preview file', [
        makeWs26Error({ code: EC.outputWriteFailed, path: file.localPath, message: 'Could not write preview file' })
      ]);
    }
  }
  const manifestDestination = join(root, WS26_PREVIEW_MANIFEST_FILE);
  assertInsideRoot(root, manifestDestination);
  try {
    await writeFile(manifestDestination, preview.previewManifestBytes, { encoding: 'utf8', flag: 'wx' });
  } catch {
    throw new Ws26Error(EC.outputWriteFailed, 'Could not write preview manifest file', [
      makeWs26Error({ code: EC.outputWriteFailed, path: WS26_PREVIEW_MANIFEST_FILE, message: 'Could not write preview manifest' })
    ]);
  }
  return freezeDeep({
    ok: true,
    directory: root,
    notice: WS26_LOCAL_PREVIEW_NOTICE,
    approvalRecorded: false,
    publication: false,
    manifestFile: WS26_PREVIEW_MANIFEST_FILE,
    preview,
    manifest: preview.manifest,
    manifestDigest: preview.manifestDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    previewDigest: preview.digest,
    fileCount: preview.files.length
  });
}

async function walkDirectory(root, current = root, found = []) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(current, entry.name);
    if (entry.isSymbolicLink()) {
      found.push({ path: relative(root, full).split(sep).join('/'), kind: 'symlink' });
    } else if (entry.isDirectory()) {
      await walkDirectory(root, full, found);
    } else if (entry.isFile()) {
      found.push({ path: relative(root, full).split(sep).join('/'), kind: 'file' });
    } else {
      found.push({ path: relative(root, full).split(sep).join('/'), kind: 'other' });
    }
  }
  return found;
}

export async function verifyLocalPreviewDirectory(options = {}) {
  const opts = readOptions(options, VERIFY_DIRECTORY_KEYS, 'verifyLocalPreviewDirectory');
  const directory = opts.directory;
  if (typeof directory !== 'string' || directory.trim().length === 0) {
    throw new Ws26Error(EC.outputRequired, 'A preview directory is required', [
      makeWs26Error({ code: EC.outputRequired, path: 'directory', message: 'A preview directory is required' })
    ]);
  }
  const errors = [];
  const push = (code, path, message) => {
    if (errors.some(entry => entry.code === code && entry.path === path)) return;
    errors.push(makeWs26Error({ code, path, message }));
  };

  const fallbackSpecJson = opts.approvedOutput === undefined && opts.specJson === undefined &&
    isPlainObject(opts.preview) && typeof opts.preview.specJson === 'string'
    ? opts.preview.specJson
    : undefined;
  const resolvedSpecJson = opts.specJson ?? fallbackSpecJson;
  let fresh;
  try {
    fresh = generateExactPreview({
      host: opts.host,
      approvedOutput: opts.approvedOutput,
      specJson: resolvedSpecJson
    });
  } catch (error) {
    if (error instanceof Ws26Error) throw error;
    throw new Ws26Error(EC.unexpectedError, 'Could not generate expected preview for directory verification');
  }
  if (opts.preview !== undefined) {
    if (!isPlainObject(opts.preview)) {
      throw new Ws26Error('invalid_options', 'preview must be a structured preview object');
    }
    const previewCheck = verifyExactPreview({
      host: opts.host,
      approvedOutput: opts.approvedOutput,
      specJson: resolvedSpecJson,
      preview: opts.preview
    });
    for (const entry of previewCheck.errors) {
      push(entry.code, entry.path, entry.message);
    }
  }

  const root = resolve(directory);
  let rootStat = null;
  try {
    rootStat = await lstat(root);
  } catch {
    push(EC.directoryMismatch, 'directory', 'Preview directory does not exist');
  }
  let filesChecked = 0;
  let manifestMatches = false;
  if (rootStat) {
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      push(EC.unsafePath, 'directory', 'Preview directory must be a real directory, not a symlink or file');
    } else {
      const expected = new Map();
      for (const file of fresh.files) {
        assertSafeLocalPath(file.localPath);
        expected.set(file.localPath, Buffer.from(file.content, 'utf8'));
      }
      expected.set(WS26_PREVIEW_MANIFEST_FILE, Buffer.from(fresh.previewManifestBytes, 'utf8'));
      let found = [];
      try {
        found = await walkDirectory(root);
      } catch {
        push(EC.directoryMismatch, 'directory', 'Preview directory could not be read');
      }
      const actual = new Map();
      for (const entry of found) {
        if (entry.kind !== 'file') {
          push(EC.unsafePath, entry.path, 'Preview directory contains a symlink or non-file entry');
          continue;
        }
        if (!expected.has(entry.path)) {
          push(EC.directoryMismatch, entry.path, 'Preview directory contains an unexpected file');
          continue;
        }
        actual.set(entry.path, true);
      }
      for (const [relativePath, expectedBytes] of expected) {
        if (!actual.has(relativePath)) {
          push(EC.directoryMismatch, relativePath, 'Preview directory is missing an expected file');
          continue;
        }
        const full = join(root, relativePath);
        assertInsideRoot(root, full);
        let stat;
        try {
          stat = await lstat(full);
        } catch {
          push(EC.directoryMismatch, relativePath, 'Expected preview file is missing');
          continue;
        }
        if (stat.isSymbolicLink() || !stat.isFile()) {
          push(EC.unsafePath, relativePath, 'Expected preview file must be a regular file');
          continue;
        }
        let bytes;
        try {
          bytes = await readFile(full);
        } catch {
          push(EC.directoryMismatch, relativePath, 'Expected preview file could not be read');
          continue;
        }
        filesChecked += 1;
        if (relativePath === WS26_PREVIEW_MANIFEST_FILE) {
          manifestMatches = bytes.equals(expectedBytes);
          if (!manifestMatches) {
            push(EC.manifestMismatch, relativePath, 'Preview manifest bytes do not match deterministic build output');
          }
        } else if (!bytes.equals(expectedBytes)) {
          push(EC.previewContentMismatch, relativePath, 'Preview file bytes do not match deterministic output');
        }
      }
    }
  }
  const frozenErrors = Object.freeze(errors);
  return freezeDeep({
    schema: WS26_DIRECTORY_VERIFICATION_SCHEMA,
    version: WS26_DIRECTORY_VERIFICATION_VERSION,
    ok: frozenErrors.length === 0,
    errors: frozenErrors,
    formattedErrors: formatWs26Errors(frozenErrors),
    filesChecked,
    manifestMatches,
    previewDigest: fresh.digest,
    manifestDigest: fresh.manifestDigest,
    contentHash: fresh.contentHash,
    buildHash: fresh.buildHash
  });
}

function createSnapshotServer(files) {
  const routes = new Map();
  for (const { localPath, content } of files) {
    const type = CONTENT_TYPES[localPath.split('.').pop()] ?? 'text/plain';
    const entry = { type: type + '; charset=utf-8', body: Buffer.from(content, 'utf8') };
    routes.set('/' + localPath, entry);
    if (/(^|\/)index\.html$/.test(localPath)) {
      routes.set('/' + localPath.slice(0, -'index.html'.length), entry);
    }
  }
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy',
      "default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end('Method not allowed');
      return;
    }
    const entry = routes.get(String(req.url).split('?')[0]);
    if (!entry) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': entry.type });
    res.end(req.method === 'HEAD' ? undefined : entry.body);
  });
}

// Serves only the bytes of a verified exact preview, snapshotted before listen.
// Disk is never read, so later edits to a preview directory cannot change a response.
export async function serveLocalPreview(options = {}) {
  const { port = 4173, ...evidence } = readOptions(options, SERVE_KEYS, 'serveLocalPreview');
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Ws26Error(EC.invalidPort, 'Port must be between 0 and 65535', [
      makeWs26Error({ code: EC.invalidPort, path: 'port', message: 'Invalid preview port' })
    ]);
  }
  // Copy once, then verify and serve that copy: caller getters cannot swap bytes in between.
  const preview = structuredClone(evidence.preview);
  const check = verifyExactPreview({ ...evidence, preview });
  if (!check.ok) {
    throw new Ws26Error(check.errors[0].code, 'Refusing to serve an unverified preview', check.errors);
  }
  const server = createSnapshotServer(preview.files);
  return new Promise((resolveListen, rejectListen) => {
    const onError = error => {
      server.removeListener('listening', onListen);
      const message = error && typeof error.message === 'string' ? error.message : 'Preview server failed';
      rejectListen(new Ws26Error('preview_server_failed', message));
    };
    const onListen = () => {
      server.removeListener('error', onError);
      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;
      resolveListen(Object.freeze({
        server,
        host: '127.0.0.1',
        port: actualPort,
        url: 'http://127.0.0.1:' + actualPort + '/',
        notice: 'Loopback-only preview of the verified exact bytes; not approval, export or publication.'
      }));
    };
    server.once('error', onError);
    server.once('listening', onListen);
    server.listen(port, '127.0.0.1');
  });
}

export const writeModularPreview = writeLocalPreviewDirectory;
export const verifyModularPreviewDirectory = verifyLocalPreviewDirectory;
