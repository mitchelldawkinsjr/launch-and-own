// WS27 Node-only export writer and clean-environment independent build
// verifier. Local directory writes are brand-new only (exclusive create).
// The clean build extracts the standalone source into a fresh temp directory,
// runs its own build script with a minimal environment and no network/central
// services, and compares rebuilt bytes to the static ZIP and manifest. No
// publication or provider call exists here.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  WS27_APPROVED_SCOPE,
  WS27_CLEAN_BUILD_SCHEMA,
  WS27_CLEAN_BUILD_VERSION,
  WS27_DEFAULT_OUTPUT_DIR,
  WS27_DIRECTORY_MANIFEST_FILE,
  WS27_DIRECTORY_SCHEMA,
  WS27_DIRECTORY_VERSION,
  WS27_ERROR_CODES as EC,
  WS27_LIMITS,
  WS27_NOTICE,
  WS27_SOURCE_ARCHIVE_FILE,
  WS27_SOURCE_PATHS,
  WS27_STATIC_ARCHIVE_FILE,
  WS27_STATIC_OUTPUT_EXTENSIONS
} from './contract.js';
import { errorFromList, makeWs27Error, Ws27Error } from './errors.js';
import { createStandaloneExport } from './standalone.js';
import { collectEngineSourceFiles } from './repository.js';
import {
  pathSafetyError,
  validateStandaloneOutputFiles,
  validateStandaloneSourceFiles
} from './validate.js';
import { readStoreZip } from './zip.js';
import { canonicalJson, containsFunction, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sha256Text = text => sha256(Buffer.from(text, 'utf8'));

function readOptions(options, allowed, label) {
  if (!isPlainObject(options)) throw new Ws27Error('invalid_options', label + ' options must be a plain object');
  for (const key of Object.keys(options)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype' || !allowed.includes(key)) {
      throw new Ws27Error('unknown_option', 'Unknown ' + label + ' option');
    }
  }
  if (containsFunction(options)) {
    throw new Ws27Error('callback_not_accepted', 'Structured data only; callback-like values are not accepted');
  }
  return options;
}

function assertInsideRoot(root, destination) {
  const rel = relative(root, destination);
  if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Ws27Error(EC.unsafePath, 'Refusing output path outside the target directory');
  }
}

function decodeText(bytes, path) {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new Ws27Error(EC.invalidUtf8, 'Archive entry is not valid UTF-8: ' + path);
  }
}

export async function writeStandaloneExportDirectory(options = {}) {
  const opts = readOptions(options,
    ['host', 'approvedOutput', 'specJson', 'preview', 'engineSources', 'outputDirectory'],
    'writeStandaloneExportDirectory');
  const outputDirectory = opts.outputDirectory;
  if (typeof outputDirectory !== 'string' || outputDirectory.trim().length === 0) {
    throw new Ws27Error(EC.outputRequired, 'A brand-new output directory is required', [
      makeWs27Error({ code: EC.outputRequired, path: 'outputDirectory', message: 'A new output directory is required' })
    ]);
  }
  const bundle = createStandaloneExport({
    host: opts.host,
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson,
    preview: opts.preview,
    engineSources: opts.engineSources ?? collectEngineSourceFiles()
  });
  const root = resolve(outputDirectory);
  try {
    await mkdir(root);
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      throw new Ws27Error(EC.outputExists, 'Output directory already exists: ' + root +
        '. Choose a new output path; this writer never overwrites an existing folder.', [
        makeWs27Error({ code: EC.outputExists, path: 'outputDirectory', message: 'Output directory already exists' })
      ]);
    }
    if (error && error.code === 'ENOENT') {
      throw new Ws27Error(EC.outputParentMissing, 'Parent directory does not exist for the export path', [
        makeWs27Error({ code: EC.outputParentMissing, path: 'outputDirectory', message: 'Parent directory does not exist' })
      ]);
    }
    throw new Ws27Error(EC.outputWriteFailed, 'Could not create the export output directory', [
      makeWs27Error({ code: EC.outputWriteFailed, path: 'outputDirectory', message: 'Could not create output directory' })
    ]);
  }
  const manifestText = JSON.stringify(bundle.manifest, null, 2) + '\n';
  const artifacts = [
    { name: WS27_SOURCE_ARCHIVE_FILE, bytes: bundle.sourcePackage.archive.bytes },
    { name: WS27_STATIC_ARCHIVE_FILE, bytes: bundle.staticBuild.archive.bytes },
    { name: WS27_DIRECTORY_MANIFEST_FILE, bytes: encoder.encode(manifestText) }
  ];
  const writtenFiles = [];
  for (const artifact of artifacts) {
    const destination = join(root, artifact.name);
    assertInsideRoot(root, destination);
    try {
      await writeFile(destination, artifact.bytes, { flag: 'wx' });
    } catch {
      throw new Ws27Error(EC.outputWriteFailed, 'Could not write export artifact: ' + artifact.name, [
        makeWs27Error({ code: EC.outputWriteFailed, path: artifact.name, message: 'Could not write export file' })
      ]);
    }
    writtenFiles.push({
      path: artifact.name,
      sha256: sha256(artifact.bytes),
      bytes: artifact.bytes.byteLength
    });
  }
  return freezeDeep({
    schema: WS27_DIRECTORY_SCHEMA,
    version: WS27_DIRECTORY_VERSION,
    ok: true,
    directory: root,
    notice: WS27_NOTICE,
    approvedScope: WS27_APPROVED_SCOPE,
    approvalRecorded: false,
    publication: false,
    published: false,
    ownerApprovalRequired: true,
    centralServicesRequired: false,
    manifestFile: WS27_DIRECTORY_MANIFEST_FILE,
    sourceArchiveFile: WS27_SOURCE_ARCHIVE_FILE,
    staticArchiveFile: WS27_STATIC_ARCHIVE_FILE,
    files: writtenFiles,
    manifest: bundle.manifest,
    specDigest: bundle.specDigest,
    contentHash: bundle.contentHash,
    buildHash: bundle.buildHash,
    sourceArchiveSha256: bundle.sourcePackage.archive.sha256,
    staticArchiveSha256: bundle.staticBuild.archive.sha256,
    commands: bundle.sourcePackage.commands
  });
}

async function walkFiles(root, current = root, found = []) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(current, entry.name);
    if (entry.isSymbolicLink()) {
      found.push({ path: relative(root, full).split(sep).join('/'), kind: 'symlink' });
    } else if (entry.isDirectory()) {
      await walkFiles(root, full, found);
    } else if (entry.isFile()) {
      found.push({ path: relative(root, full).split(sep).join('/'), kind: 'file' });
    } else {
      found.push({ path: relative(root, full).split(sep).join('/'), kind: 'other' });
    }
  }
  return found;
}

function cleanEnvironment() {
  const env = { PATH: process.env.PATH ?? '' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

export async function verifyCleanStandaloneBuild(options = {}) {
  const opts = readOptions(options,
    ['sourceZipBytes', 'staticZipBytes', 'expectedStaticFiles', 'keep'],
    'verifyCleanStandaloneBuild');
  const sourceZipBytes = opts.sourceZipBytes;
  const staticZipBytes = opts.staticZipBytes;
  if (!(sourceZipBytes instanceof Uint8Array) || !(staticZipBytes instanceof Uint8Array)) {
    throw new Ws27Error(EC.invalidOptions, 'sourceZipBytes and staticZipBytes Uint8Array inputs are required', [
      makeWs27Error({ code: EC.invalidOptions, path: 'sourceZipBytes', message: 'ZIP byte arrays are required' })
    ]);
  }
  if (sourceZipBytes.byteLength > WS27_LIMITS.maxSourceZipBytes ||
    staticZipBytes.byteLength > WS27_LIMITS.maxZipBytes) {
    throw new Ws27Error(EC.archiveTooLarge, 'Source or static ZIP exceeds the archive size limit');
  }
  let sourceEntries;
  let staticEntries;
  try {
    sourceEntries = readStoreZip(sourceZipBytes, {
      maxFiles: WS27_LIMITS.maxSourceFiles,
      maxTotalBytes: WS27_LIMITS.maxSourceTotalBytes
    });
    staticEntries = readStoreZip(staticZipBytes, {
      maxFiles: WS27_LIMITS.maxStaticFiles,
      maxTotalBytes: WS27_LIMITS.maxStaticTotalBytes
    });
  } catch (error) {
    throw new Ws27Error(EC.invalidArchive, 'Source or static archive is invalid or unsafe: ' +
      (typeof error?.message === 'string' && error.message.length <= 80 ? error.message : 'invalid_archive'));
  }
  if (sourceEntries.length !== WS27_SOURCE_PATHS.length) {
    throw new Ws27Error(EC.invalidArchive, 'Source archive does not contain the exact standalone source allowlist');
  }
  const sourceFiles = sourceEntries.map(entry => ({
    path: entry.path,
    content: decodeText(entry.bytes, entry.path)
  }));
  const sourceCheck = validateStandaloneSourceFiles(sourceFiles);
  if (!sourceCheck.ok) {
    throw errorFromList(sourceCheck.errors, sourceCheck.errors[0]?.code ?? EC.invalidArchive,
      'Source archive failed standalone source validation');
  }
  // build.mjs opens every path listed here, so it must be exactly the pinned engine list.
  let configEngineFiles;
  try {
    configEngineFiles = JSON.parse(sourceFiles.find(file => file.path === 'build-config.json').content)?.engineFiles;
  } catch {
    throw new Ws27Error(EC.invalidArchive, 'Source archive build-config.json is not valid JSON');
  }
  const pinnedEngineFiles = sourceCheck.files.filter(file => file.role === 'engine')
    .map(({ path, sha256: digest, bytes }) => ({ path, sha256: digest, bytes }));
  if (configEngineFiles === undefined || canonicalJson(configEngineFiles) !== canonicalJson(pinnedEngineFiles)) {
    throw new Ws27Error(EC.engineSourceMismatch, 'Build config engine list does not match the reviewed engine files');
  }
  const staticFiles = staticEntries.map(entry => ({
    path: entry.path,
    content: decodeText(entry.bytes, entry.path)
  }));
  const staticCheck = validateStandaloneOutputFiles(staticFiles, {
    expectedLocalPaths: staticFiles.map(file => file.path)
  });
  if (!staticCheck.ok) {
    throw errorFromList(staticCheck.errors, staticCheck.errors[0]?.code ?? EC.invalidArchive,
      'Static archive failed standalone output validation');
  }
  for (const file of staticFiles) {
    if (!WS27_STATIC_OUTPUT_EXTENSIONS.includes(file.path.split('.').pop()?.toLowerCase() ?? '')) {
      throw new Ws27Error(EC.unauthorizedAsset, 'Static archive contains an output not in the extension allowlist');
    }
  }
  if (opts.expectedStaticFiles !== undefined) {
    if (!Array.isArray(opts.expectedStaticFiles)) {
      throw new Ws27Error(EC.invalidOptions, 'expectedStaticFiles must be an array');
    }
    const expected = opts.expectedStaticFiles;
    const expectedByPath = new Map();
    for (const file of expected) {
      if (!isPlainObject(file) || typeof file.path !== 'string' || expectedByPath.has(file.path)) {
        throw new Ws27Error(EC.cleanBuildMismatch, 'Expected static files list contains an invalid or duplicate path');
      }
      expectedByPath.set(file.path, file);
    }
    const matchesExpected = expected.length === staticFiles.length && staticFiles.every(actual => {
      const file = expectedByPath.get(actual.path);
      if (!file) return false;
      const digest = sha256Text(actual.content);
      if (file.sha256 !== undefined && file.sha256 !== digest) return false;
      if (file.bytes !== undefined && file.bytes !== encoder.encode(actual.content).length) return false;
      if (file.content !== undefined && file.content !== actual.content) return false;
      return true;
    });
    if (!matchesExpected) {
      throw new Ws27Error(EC.cleanBuildMismatch, 'Expected static files do not match the static archive');
    }
  }

  const root = await mkdtemp(join(tmpdir(), 'ws27-clean-'));
  let keepTemp = false;
  try {
    for (const file of sourceFiles) {
      const pathError = pathSafetyError(file.path);
      if (pathError) throw new Ws27Error(pathError.code, pathError.message);
      const destination = join(root, file.path);
      assertInsideRoot(root, destination);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' });
    }
    const commandsRun = [];
    const run = args => {
      const result = spawnSync(process.execPath, ['build.mjs', ...args], {
        cwd: root,
        env: cleanEnvironment(),
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 1024 * 1024
      });
      commandsRun.push('node build.mjs ' + args.join(' '));
      if (result.error || result.status !== 0) {
        throw new Ws27Error(EC.cleanBuildFailed,
          'Clean independent build failed: ' +
          (result.error?.message ?? String(result.stderr ?? '').split('\n')[0] ?? 'nonzero exit').slice(0, 180));
      }
      let parsed;
      try {
        parsed = JSON.parse(result.stdout);
      } catch {
        throw new Ws27Error(EC.cleanBuildFailed, 'Clean independent build did not print JSON output');
      }
      if (!parsed || parsed.ok !== true) {
        throw new Ws27Error(EC.cleanBuildFailed, 'Clean independent build reported failure');
      }
      return parsed;
    };
    run(['--out', WS27_DEFAULT_OUTPUT_DIR]);
    const verifyResult = run(['--check']);
    const distRoot = join(root, WS27_DEFAULT_OUTPUT_DIR);
    const distEntries = await walkFiles(distRoot);
    if (distEntries.some(entry => entry.kind !== 'file')) {
      throw new Ws27Error(EC.cleanBuildMismatch, 'Clean build output contains a non-regular entry');
    }
    const builtPaths = distEntries.map(entry => entry.path).sort();
    const staticPaths = staticFiles.map(file => file.path).sort();
    if (builtPaths.length !== staticPaths.length ||
      !builtPaths.every((path, index) => path === staticPaths[index])) {
      throw new Ws27Error(EC.cleanBuildMismatch, 'Clean build output file list does not match the static archive');
    }
    const builtFiles = [];
    for (const relativePath of builtPaths) {
      const full = join(distRoot, relativePath);
      assertInsideRoot(distRoot, full);
      const stat = await lstat(full);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Ws27Error(EC.cleanBuildMismatch, 'Clean build output must contain regular files only');
      }
      const bytes = await readFile(full);
      const expectedEntry = staticEntries.find(entry => entry.path === relativePath);
      if (!expectedEntry || expectedEntry.bytes.byteLength !== bytes.byteLength ||
        !expectedEntry.bytes.every((byte, index) => byte === bytes[index])) {
        throw new Ws27Error(EC.cleanBuildMismatch,
          'Clean build bytes do not exactly match the static archive entry: ' + relativePath);
      }
      builtFiles.push({
        path: relativePath,
        sha256: sha256(bytes),
        bytes: bytes.byteLength
      });
    }
    const result = {
      schema: WS27_CLEAN_BUILD_SCHEMA,
      version: WS27_CLEAN_BUILD_VERSION,
      ok: true,
      notice: 'The standalone source archive rebuilt independently in a fresh temp directory with a minimal environment and no network/central services. Rebuilt bytes exactly match the static ZIP artifact.',
      approvedScope: WS27_APPROVED_SCOPE,
      cleanEnvironment: true,
      centralServicesRequired: false,
      networkUsed: false,
      sourceFileCount: sourceFiles.length,
      staticFileCount: staticFiles.length,
      builtFiles,
      matchesStaticArchive: true,
      matchesExpectedStaticFiles: opts.expectedStaticFiles !== undefined,
      specDigest: verifyResult.specDigest,
      contentHash: verifyResult.contentHash,
      buildHash: verifyResult.buildHash,
      sourceArchiveSha256: sha256(sourceZipBytes),
      staticArchiveSha256: sha256(staticZipBytes),
      commandsRun
    };
    if (opts.keep === true) {
      keepTemp = true;
      return freezeDeep({ ...result, tempDirectory: root, tempRemoved: false });
    }
    return freezeDeep({ ...result, tempRemoved: true });
  } finally {
    if (!keepTemp) await rm(root, { recursive: true, force: true });
  }
}

// Reads one export artifact without following a link and never past maxBytes.
async function readArtifact(root, name, maxBytes, tooLargeCode) {
  const path = join(root, name);
  let handle;
  try {
    // lstat covers platforms without O_NOFOLLOW; the open flags close the race elsewhere.
    if (!(await lstat(path)).isFile()) {
      throw new Ws27Error(EC.unsafePath, 'Export artifact must be a regular file: ' + name);
    }
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Ws27Error(EC.unsafePath, 'Export artifact must be a regular file: ' + name);
    if (stat.size > maxBytes) throw new Ws27Error(tooLargeCode, 'Export artifact exceeds the size limit: ' + name);
    // One spare byte detects a file that grew after the size check.
    const buffer = new Uint8Array(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length !== stat.size) {
      throw new Ws27Error(EC.directoryMismatch, 'Export artifact changed while it was read: ' + name);
    }
    return buffer.subarray(0, length);
  } catch (error) {
    if (error instanceof Ws27Error) throw error;
    if (error?.code === 'ELOOP') throw new Ws27Error(EC.unsafePath, 'Export artifact must be a regular file: ' + name);
    throw new Ws27Error(EC.directoryMismatch, 'Export directory is missing the expected artifacts');
  } finally {
    await handle?.close();
  }
}

export async function verifyCleanBuildFromDirectory(directory) {
  if (typeof directory !== 'string' || directory.trim().length === 0) {
    throw new Ws27Error(EC.outputRequired, 'An export directory is required');
  }
  const root = resolve(directory);
  let stat;
  try {
    stat = await lstat(root);
  } catch {
    throw new Ws27Error(EC.directoryMismatch, 'Export directory does not exist');
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Ws27Error(EC.unsafePath, 'Export directory must be a real directory');
  }
  const manifestBytes = await readArtifact(root, WS27_DIRECTORY_MANIFEST_FILE, WS27_LIMITS.maxManifestBytes, EC.fileTooLarge);
  const sourceZipBytes = await readArtifact(root, WS27_SOURCE_ARCHIVE_FILE, WS27_LIMITS.maxSourceZipBytes, EC.archiveTooLarge);
  const staticZipBytes = await readArtifact(root, WS27_STATIC_ARCHIVE_FILE, WS27_LIMITS.maxZipBytes, EC.archiveTooLarge);
  let manifest;
  try {
    manifest = JSON.parse(decodeText(manifestBytes, WS27_DIRECTORY_MANIFEST_FILE));
  } catch {
    throw new Ws27Error(EC.directoryMismatch, 'Standalone manifest is not valid JSON');
  }
  if (!isPlainObject(manifest) || manifest.source !== 'site-spec' ||
    manifest.importedZipSeparate !== true || manifest.publication !== false ||
    manifest.approvalRecorded !== false) {
    throw new Ws27Error(EC.manifestMismatch, 'Standalone manifest is missing required offline export fields');
  }
  if (manifest.sourceArchive?.sha256 !== sha256(sourceZipBytes) ||
    manifest.staticArchive?.sha256 !== sha256(staticZipBytes)) {
    throw new Ws27Error(EC.manifestMismatch, 'Standalone archive hashes do not match the manifest');
  }
  const clean = await verifyCleanStandaloneBuild({ sourceZipBytes, staticZipBytes });
  return freezeDeep({
    ...clean,
    manifestFile: WS27_DIRECTORY_MANIFEST_FILE,
    manifestVerified: true,
    directory: root
  });
}
