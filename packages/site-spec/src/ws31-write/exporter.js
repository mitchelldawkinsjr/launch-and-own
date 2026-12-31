// WS31 Node-only owner review bundle writer (M6 hub #313, work thread #420).
//
// Writes the validated handoff JSON/Markdown, registry, compatibility and
// performance reports, exact preview example, extracted customer-owned source
// example and archive files into a brand-new output directory only. It never
// overwrites an existing directory, never edits the repository, release matrix
// or production files and performs no network or provider calls.

import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { canonicalJson } from '../ws23-verify/shared.js';
import { readStoreZip } from '../ws27-standalone/index.js';
import { WS31_ERROR_CODES } from './contract.js';
import { renderWs31HandoffMarkdown, validateWs31Handoff } from './handoff.js';

const encoder = new TextEncoder();
const SAFE_RELATIVE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\)[A-Za-z0-9._/-]+$/;

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function makeError(code, message, detail = null) {
  const error = new Error(message);
  error.code = code;
  if (detail) error.detail = detail;
  return error;
}

function assertSafePath(root, relativePath) {
  if (typeof relativePath !== 'string' || relativePath.length === 0 ||
    !SAFE_RELATIVE_PATH.test(relativePath) || relativePath.includes('\\')) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Unsafe bundle path: ' + String(relativePath));
  }
  const destination = resolve(root, relativePath);
  const rel = relative(root, destination);
  if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Bundle path escapes output directory');
  }
  return destination;
}

function validateExamplesAgainstHandoff({
  handoff,
  preview,
  standaloneBundle,
  sourceEntries,
  staticEntries
}) {
  if (!preview || !Array.isArray(preview.files) ||
    !standaloneBundle?.sourcePackage?.archive?.bytes ||
    !standaloneBundle?.staticBuild?.archive?.bytes) {
    throw makeError(WS31_ERROR_CODES.invalidHandoff, 'Writer requires the live preview and standalone bundle');
  }
  const previewFromHandoff = handoff.previewExample.files.map(file => ({
    path: file.path,
    localPath: file.localPath,
    sha256: file.sha256,
    bytes: file.bytes,
    content: file.content
  }));
  const previewActual = preview.files.map(file => ({
    path: file.path,
    localPath: file.localPath,
    sha256: file.sha256,
    bytes: file.bytes,
    content: file.content
  }));
  if (canonicalJson(previewActual) !== canonicalJson(previewFromHandoff)) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Live preview files do not match the handoff preview example');
  }
  if (!preview.manifest ||
    preview.manifest.specDigest !== handoff.previewExample.specDigest ||
    preview.manifest.planDigest !== handoff.previewExample.planDigest ||
    preview.manifest.identityDigest !== handoff.previewExample.identityDigest ||
    preview.manifest.contentHash !== handoff.previewExample.contentHash ||
    preview.manifest.buildHash !== handoff.previewExample.buildHash ||
    canonicalJson(preview.manifest.files) !== canonicalJson(handoff.previewExample.files.map(file => ({
      path: file.path,
      localPath: file.localPath,
      sha256: file.sha256,
      bytes: file.bytes
    })))) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Preview manifest does not match the handoff preview example');
  }
  const manifestBytes = Buffer.from(JSON.stringify(preview.manifest, null, 2) + '\n', 'utf8');
  if (sha256Bytes(manifestBytes) !== handoff.previewExample.previewManifestSha256) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Preview manifest hash does not match the handoff preview example');
  }

  const sourceArchiveBytes = Buffer.from(standaloneBundle.sourcePackage.archive.bytes);
  const staticArchiveBytes = Buffer.from(standaloneBundle.staticBuild.archive.bytes);
  if (sha256Bytes(sourceArchiveBytes) !== handoff.sourceExample.sourceArchive.sha256 ||
    sourceArchiveBytes.byteLength !== handoff.sourceExample.sourceArchive.bytes) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Source archive does not match the handoff source example');
  }
  if (sha256Bytes(staticArchiveBytes) !== handoff.sourceExample.staticArchive.sha256 ||
    staticArchiveBytes.byteLength !== handoff.sourceExample.staticArchive.bytes) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Static archive does not match the handoff source example');
  }

  const sourceArchive = readStoreZip(standaloneBundle.sourcePackage.archive.bytes);
  const sourceActual = sourceArchive
    .map(entry => ({
      path: entry.path,
      sha256: sha256Bytes(entry.bytes),
      bytes: entry.bytes.byteLength
    }))
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  const sourceExpected = handoff.sourceExample.sourceArchive.entries.map(entry => ({
    path: entry.path,
    sha256: entry.sha256,
    bytes: entry.bytes
  }));
  if (canonicalJson(sourceActual) !== canonicalJson(sourceExpected)) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Source archive entries do not match the handoff source example');
  }

  const staticFiles = standaloneBundle.staticBuild.files.map(file => ({
    path: file.path,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const staticExpected = handoff.sourceExample.staticArchive.entries.map(entry => ({
    path: entry.path,
    sha256: entry.sha256,
    bytes: entry.bytes
  }));
  if (canonicalJson(staticFiles) !== canonicalJson(staticExpected)) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Static build files do not match the handoff source example');
  }
  if (sourceEntries && sourceEntries.length !== sourceArchive.length) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Source entry bytes do not match the source archive');
  }
  if (staticEntries && staticEntries.length !== standaloneBundle.staticBuild.files.length) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Static entry bytes do not match the static build');
  }
}

export async function writeWs31HandoffBundle(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw makeError(WS31_ERROR_CODES.invalidOptions, 'writeWs31HandoffBundle options must be an object');
  }
  for (const key of Object.keys(options)) {
    if (!['handoff', 'outputDirectory', 'preview', 'standaloneBundle', 'sourceEntries', 'staticEntries'].includes(key)) {
      throw makeError(WS31_ERROR_CODES.unknownOption, 'Unknown writeWs31HandoffBundle option');
    }
  }
  const outputDirectory = options.outputDirectory;
  if (typeof outputDirectory !== 'string' || outputDirectory.trim().length === 0) {
    throw makeError(WS31_ERROR_CODES.outputRequired, 'A brand-new output directory is required');
  }
  const handoff = options.handoff;
  const validation = validateWs31Handoff(handoff);
  if (!validation.ok) {
    throw makeError(WS31_ERROR_CODES.invalidHandoff,
      'Refusing to write an invalid WS31 handoff: ' + validation.formattedErrors.slice(0, 3).join('; '));
  }
  validateExamplesAgainstHandoff({
    handoff,
    preview: options.preview,
    standaloneBundle: options.standaloneBundle,
    sourceEntries: options.sourceEntries,
    staticEntries: options.staticEntries
  });

  const markdown = renderWs31HandoffMarkdown(handoff);
  const markdownBytes = encoder.encode(markdown);
  if (markdownBytes.byteLength > 256 * 1024) {
    throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Generated handoff Markdown exceeds the bounded size');
  }
  const jsonBytes = text => encoder.encode(text);
  const files = [];
  const addFile = (path, bytes) => {
    if (!(bytes instanceof Uint8Array)) throw makeError(WS31_ERROR_CODES.bundleInvalid, 'Bundle file bytes are required');
    files.push({ path, bytes });
  };
  addFile('handoff.json', jsonBytes(JSON.stringify(handoff, null, 2) + '\n'));
  addFile('handoff.md', markdownBytes);
  addFile('registry.json', jsonBytes(JSON.stringify(handoff.registry, null, 2) + '\n'));
  addFile('reports/compatibility.json', jsonBytes(JSON.stringify(handoff.compatibility, null, 2) + '\n'));
  addFile('reports/performance.json', jsonBytes(JSON.stringify(handoff.performance, null, 2) + '\n'));
  addFile('examples/preview-manifest.json', jsonBytes(JSON.stringify(options.preview.manifest, null, 2) + '\n'));
  for (const file of handoff.previewExample.files) {
    assertSafePath('/ws31-preview', file.localPath);
    addFile('examples/preview/' + file.localPath, jsonBytes(file.content));
  }
  addFile('examples/site-source.zip', new Uint8Array(options.standaloneBundle.sourcePackage.archive.bytes));
  addFile('examples/site-static.zip', new Uint8Array(options.standaloneBundle.staticBuild.archive.bytes));

  const sourceEntries = [...readStoreZip(options.standaloneBundle.sourcePackage.archive.bytes)]
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  for (const entry of sourceEntries) {
    assertSafePath('/ws31-source', entry.path);
    addFile('examples/source/' + entry.path, new Uint8Array(entry.bytes));
  }

  const manifestEntries = files.map(file => ({
    path: file.path,
    sha256: sha256Bytes(file.bytes),
    bytes: file.bytes.byteLength
  }));
  const exampleManifest = {
    schema: 'launch-and-own/ws31-example-manifest',
    version: 1,
    notice: 'Deterministic hash manifest for the WS31 owner review bundle. It does not record owner approval, publication or deployment.',
    handoffDigest: handoff.handoffDigest,
    exactCommit: handoff.exactCommit,
    registryDigest: handoff.registryDigest,
    previewDigest: handoff.previewExample.previewDigest,
    sourceArchiveSha256: handoff.sourceExample.sourceArchive.sha256,
    staticArchiveSha256: handoff.sourceExample.staticArchive.sha256,
    files: manifestEntries
  };
  const exampleManifestBytes = jsonBytes(JSON.stringify(exampleManifest, null, 2) + '\n');
  addFile('examples/example-manifest.json', exampleManifestBytes);

  const root = resolve(outputDirectory);
  let created = false;
  try {
    await mkdir(root);
    created = true;
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw makeError(WS31_ERROR_CODES.outputExists,
        'Output directory already exists; choose a new path: ' + root);
    }
    if (error && error.code === 'ENOENT') {
      throw makeError(WS31_ERROR_CODES.outputParentMissing,
        'Parent directory does not exist for the WS31 bundle');
    }
    throw makeError(WS31_ERROR_CODES.outputWriteFailed, 'Could not create the WS31 bundle directory');
  }

  const written = [];
  try {
    for (const file of files) {
      const destination = assertSafePath(root, file.path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.bytes, { flag: 'wx' });
      written.push({
        path: file.path,
        sha256: sha256Bytes(file.bytes),
        bytes: file.bytes.byteLength
      });
    }
  } catch (error) {
    if (created) await rm(root, { recursive: true, force: true }).catch(() => {});
    if (error && typeof error.code === 'string' && error.code.startsWith('ws31_')) throw error;
    throw makeError(WS31_ERROR_CODES.outputWriteFailed, 'Could not write the WS31 bundle artifact');
  }

  return {
    schema: 'launch-and-own/ws31-bundle-write',
    version: 1,
    ok: true,
    directory: root,
    notice: handoff.notice,
    handoffDigest: handoff.handoffDigest,
    exactCommit: handoff.exactCommit,
    approvalRecorded: false,
    publication: false,
    deployment: false,
    providerCalls: false,
    releaseMatrixChanged: false,
    markdownSha256: sha256Bytes(markdownBytes),
    files: written,
    exampleManifest
  };
}


