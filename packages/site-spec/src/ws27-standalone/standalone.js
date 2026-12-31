// WS27 standalone customer-owned source + static build export core (pure ESM).
//
// Consumes the exact WS24/WS26 approved preview, scans/enforces the static
// output allowlist and builds deterministic source/static ZIP archives. No
// Node built-ins, filesystem writes, network calls, provider bindings or
// publication code live here. Approved export reuses WS26/WS24 unchanged.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { canonicalJson, containsFunction, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  generateExactPreview,
  verifyExactPreview,
  exportApprovedModular
} from '../ws26-deterministic/index.js';
import {
  WS27_APPROVED_SCOPE,
  WS27_ASSETS_MANIFEST_SCHEMA,
  WS27_ASSETS_MANIFEST_VERSION,
  WS27_CLEAN_BUILD_SCHEMA,
  WS27_CLEAN_BUILD_VERSION,
  WS27_DEPENDENCIES,
  WS27_ENGINE_SOURCE_PATHS,
  WS27_ERROR_CODES as EC,
  WS27_LIMITS,
  WS27_MANIFEST_SCHEMA,
  WS27_MANIFEST_VERSION,
  WS27_NOTICE,
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SCHEMA,
  WS27_SCOPE,
  WS27_SOURCE_ARCHIVE_FILE,
  WS27_SOURCE_FIXED_FILES,
  WS27_SOURCE_PACKAGE_SCHEMA,
  WS27_SOURCE_PACKAGE_VERSION,
  WS27_SOURCE_PATHS,
  WS27_SOURCE_ROLE_BY_FILE,
  WS27_STATIC_ARCHIVE_FILE,
  WS27_STATIC_BUILD_SCHEMA,
  WS27_STATIC_BUILD_VERSION,
  WS27_STATIC_OUTPUT_EXTENSIONS,
  WS27_VERSION,
  WS27_VERIFICATION_SCHEMA,
  WS27_VERIFICATION_VERSION
} from './contract.js';
import { errorFromList, formatWs27Errors, makeWs27Error, Ws27Error } from './errors.js';
import {
  assertValidOutputFiles,
  assertValidSourceFiles,
  pathSafetyError,
  validateStandaloneOutputFiles,
  validateStandaloneSourceFiles,
  wrapperError
} from './validate.js';
import { writeStoreZip } from './zip.js';
import {
  assetsManifestSource,
  assetsReadmeSource,
  buildConfigSource,
  buildScriptSource,
  licenseNoticeSource,
  licensesReadmeSource,
  packageJsonSource,
  packageLockSource,
  readmeSource,
  sourceModulesSource,
  thirdPartyNoticeSource
} from './templates.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CREATE_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'engineSources']);
const VERIFY_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'engineSources', 'bundle']);
const EXPORT_KEYS = Object.freeze(['host', 'approvedOutput', 'specJson', 'preview', 'engineSources', 'sink']);
const HOST_KEYS = Object.freeze(['session', 'site', 'config', 'approval', 'report', 'decision']);

const encoder = new TextEncoder();
const byteLength = value => encoder.encode(value).length;

function freezeTree(value) {
  if (Array.isArray(value)) {
    for (const entry of value) freezeTree(entry);
    return Object.freeze(value);
  }
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    for (const entry of Object.values(value)) freezeTree(entry);
    return Object.freeze(value);
  }
  return value;
}

function readOptions(options, allowed, label) {
  if (!isPlainObject(options)) {
    throw new Ws27Error('invalid_options', label + ' options must be a plain object');
  }
  for (const key of Object.keys(options)) {
    if (FORBIDDEN_KEYS.has(key) || !allowed.includes(key)) {
      throw new Ws27Error('unknown_option', 'Unknown ' + label + ' option');
    }
  }
  return options;
}

function wrapGateError(error) {
  if (error instanceof Ws27Error) return error;
  const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : 'ws26_gate_failed';
  const message = typeof error?.message === 'string' && error.message.length > 0 && error.message.length <= 240
    ? error.message
    : 'Existing WS26/WS24 gate refused the operation';
  return new Ws27Error(code, message, [makeWs27Error({ code, message })]);
}

function normalizeEngineSources(engineSources) {
  if (engineSources === undefined) {
    throw new Ws27Error(EC.engineSourcesRequired, 'Reviewed engine source files are required for a standalone source archive', [
      makeWs27Error({ code: EC.engineSourcesRequired, path: 'engineSources', message: 'Engine source files are required' })
    ]);
  }
  if (!Array.isArray(engineSources)) {
    throw new Ws27Error(EC.invalidEngineSources, 'Engine sources must be an array of path/content entries', [
      makeWs27Error({ code: EC.invalidEngineSources, path: 'engineSources', message: 'Engine sources must be an array' })
    ]);
  }
  if (containsFunction(engineSources)) {
    throw new Ws27Error('callback_not_accepted', 'Engine sources must contain structured data only');
  }
  if (engineSources.length > WS27_LIMITS.maxSourceFiles) {
    throw new Ws27Error(EC.tooManyFiles, 'Engine sources exceed the file count limit');
  }
  const allowed = new Set(WS27_ENGINE_SOURCE_PATHS);
  const seen = new Set();
  const normalized = [];
  let totalBytes = 0;
  for (let index = 0; index < engineSources.length; index += 1) {
    const entry = engineSources[index];
    const label = 'engineSources[' + index + ']';
    if (!isPlainObject(entry)) {
      throw new Ws27Error(EC.invalidEngineSources, 'Engine source entry must be a plain object', [
        makeWs27Error({ code: EC.invalidEngineSources, path: label, message: 'Engine source entry must be an object' })
      ]);
    }
    for (const key of Object.keys(entry)) {
      if (FORBIDDEN_KEYS.has(key) || (key !== 'path' && key !== 'content')) {
        throw new Ws27Error(EC.invalidEngineSources, 'Engine source entries accept only path and content', [
          makeWs27Error({ code: EC.invalidEngineSources, path: label, message: 'Unsupported engine source field' })
        ]);
      }
    }
    if (typeof entry.path !== 'string' || typeof entry.content !== 'string') {
      throw new Ws27Error(EC.invalidEngineSources, 'Engine source path and content must be strings', [
        makeWs27Error({ code: EC.invalidEngineSources, path: label, message: 'Engine source path/content must be strings' })
      ]);
    }
    const pathError = pathSafetyError(entry.path);
    if (pathError) {
      throw new Ws27Error(pathError.code, pathError.message, [
        makeWs27Error({ code: pathError.code, path: entry.path, message: pathError.message })
      ]);
    }
    if (!allowed.has(entry.path)) {
      throw new Ws27Error(EC.unauthorizedSourcePath, 'Engine source path is not in the reviewed allowlist', [
        makeWs27Error({ code: EC.unauthorizedSourcePath, path: entry.path, message: 'Engine source path is not allowlisted' })
      ]);
    }
    if (seen.has(entry.path)) {
      throw new Ws27Error(EC.duplicatePath, 'Duplicate engine source path refused', [
        makeWs27Error({ code: EC.duplicatePath, path: entry.path, message: 'Duplicate engine source path' })
      ]);
    }
    seen.add(entry.path);
    const bytes = byteLength(entry.content);
    if (bytes > WS27_LIMITS.maxEngineFileBytes) {
      throw new Ws27Error(EC.engineTooLarge, 'Engine source file exceeds the size limit', [
        makeWs27Error({ code: EC.engineTooLarge, path: entry.path, message: 'Engine source file exceeds the size limit' })
      ]);
    }
    totalBytes += bytes;
    if (totalBytes > WS27_LIMITS.maxEngineTotalBytes) {
      throw new Ws27Error(EC.archiveTooLarge, 'Engine sources exceed the total size limit', [
        makeWs27Error({ code: EC.archiveTooLarge, path: 'engineSources', message: 'Engine sources exceed the total size limit' })
      ]);
    }
    normalized.push({ path: entry.path, content: entry.content });
  }
  for (const required of WS27_ENGINE_SOURCE_PATHS) {
    if (!seen.has(required)) {
      throw new Ws27Error(EC.engineSourceMismatch, 'A required reviewed engine source file is missing', [
        makeWs27Error({ code: EC.engineSourceMismatch, path: required, message: 'Required engine source file is missing' })
      ]);
    }
  }
  normalized.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return normalized;
}

function bytesEqual(left, right) {
  return left instanceof Uint8Array && left.length === right.length &&
    right.every((byte, index) => byte === left[index]);
}

function filesExactlyEqual(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (!isPlainObject(a) || !isPlainObject(b) ||
      a.path !== b.path || a.localPath !== b.localPath ||
      a.sha256 !== b.sha256 || a.bytes !== b.bytes ||
      a.content !== b.content) return false;
  }
  return true;
}

function validateHostShape(host) {
  if (host === undefined || host === null) {
    throw new Ws27Error('host_required', 'A trusted host context is required');
  }
  if (!isPlainObject(host)) {
    throw new Ws27Error('invalid_host', 'Host context must be a plain object');
  }
  if (containsFunction(host)) {
    throw new Ws27Error('callback_not_accepted', 'Host context must contain structured data only');
  }
  for (const key of Object.keys(host)) {
    if (!HOST_KEYS.includes(key)) {
      throw new Ws27Error('invalid_host', 'Host context contains an unsupported field');
    }
  }
  return host;
}

function resolveSpecJson(opts) {
  if (opts.specJson !== undefined) return opts.specJson;
  if (opts.approvedOutput === undefined && isPlainObject(opts.preview) && typeof opts.preview.specJson === 'string') {
    return opts.preview.specJson;
  }
  return undefined;
}

export function createStandaloneExport(options = {}) {
  const opts = readOptions(options, CREATE_KEYS, 'createStandaloneExport');
  if (containsFunction(opts)) {
    throw new Ws27Error('callback_not_accepted', 'Structured data only; callback-like values are not accepted');
  }
  const host = validateHostShape(opts.host);
  const specJson = resolveSpecJson(opts);
  if (opts.preview !== undefined && !isPlainObject(opts.preview)) {
    throw new Ws27Error('invalid_options', 'Preview evidence must be a structured object');
  }

  let preview;
  try {
    preview = generateExactPreview({
      host,
      approvedOutput: opts.approvedOutput,
      specJson
    });
    if (opts.preview !== undefined) {
      const verification = verifyExactPreview({
        host,
        approvedOutput: opts.approvedOutput,
        specJson,
        preview: opts.preview
      });
      if (!verification.ok) {
        const first = verification.errors[0];
        throw new Ws27Error(first?.code ?? EC.stalePreview,
          first?.message ?? 'Exact preview verification failed before standalone export',
          verification.errors);
      }
    }
  } catch (error) {
    throw wrapGateError(error);
  }

  const engineSources = normalizeEngineSources(opts.engineSources);

  const staticOutputFiles = preview.files.map(file => ({
    path: file.localPath,
    content: file.content,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const expectedLocalPaths = preview.manifest.files.map(file => file.localPath);
  assertValidOutputFiles(staticOutputFiles, { expectedLocalPaths });

  const specObject = JSON.parse(preview.specJson);
  const specSource = canonicalJson(specObject) + '\n';
  const specFileSha256 = sha256Hex(specSource);
  const engineFiles = engineSources.map(source => ({
    path: source.path,
    sha256: sha256Hex(source.content),
    bytes: byteLength(source.content)
  }));
  const staticConfigFiles = preview.manifest.files.map(file => ({
    path: file.path,
    localPath: file.localPath,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const identityDigest = preview.identityDigest;
  if (!/^[a-f0-9]{64}$/.test(identityDigest)) {
    throw new Ws27Error(EC.previewMismatch, 'Preview identity digest is missing');
  }
  const buildConfigText = buildConfigSource({
    approvedScope: WS27_APPROVED_SCOPE,
    identityDigest,
    specFileSha256,
    specDigest: preview.specDigest,
    planDigest: preview.digest,
    manifestDigest: preview.manifestDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    engineFiles,
    staticFiles: staticConfigFiles
  });
  const readme = readmeSource({
    specDigest: preview.specDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    fileCount: staticOutputFiles.length,
    engineCount: engineFiles.length
  });
  const assetsManifest = assetsManifestSource(preview.manifest.assets);

  const sourceMap = new Map([
    ['README.md', readme],
    ['package.json', packageJsonSource()],
    ['package-lock.json', packageLockSource()],
    ['site-spec.json', specSource],
    ['build-config.json', buildConfigText],
    ['build.mjs', buildScriptSource()],
    ['assets/README.md', assetsReadmeSource()],
    ['assets/manifest.json', assetsManifest],
    ['licenses/README.md', licensesReadmeSource()],
    ['licenses/NOTICE.md', licenseNoticeSource()],
    ['licenses/THIRD_PARTY.md', thirdPartyNoticeSource()],
    ['licenses/SOURCE_MODULES.md', sourceModulesSource(engineFiles)]
  ]);
  for (const engine of engineSources) sourceMap.set(engine.path, engine.content);
  const sourceFiles = WS27_SOURCE_PATHS.map(path => ({ path, content: sourceMap.get(path) }));
  const sourceValidation = assertValidSourceFiles(sourceFiles);

  const staticZipBytes = writeStoreZip(staticOutputFiles.map(file => ({
    path: file.path,
    content: file.content
  })));
  if (staticZipBytes.length > WS27_LIMITS.maxZipBytes) {
    throw new Ws27Error(EC.archiveTooLarge, 'Static ZIP archive exceeds the 6 MiB limit');
  }
  const sourceZipBytes = writeStoreZip(sourceFiles.map(file => ({
    path: file.path,
    content: file.content
  })));
  if (sourceZipBytes.length > WS27_LIMITS.maxSourceZipBytes) {
    throw new Ws27Error(EC.archiveTooLarge, 'Source ZIP archive exceeds the 6 MiB limit');
  }

  const staticArchiveSha256 = sha256Hex(staticZipBytes);
  const sourceArchiveSha256 = sha256Hex(sourceZipBytes);
  const staticFiles = staticOutputFiles.map(file => ({
    path: file.path,
    sourcePath: preview.files.find(entry => entry.localPath === file.path)?.path ?? null,
    sha256: file.sha256,
    bytes: file.bytes,
    content: file.content
  }));
  const sourceFileSummaries = sourceValidation.files.map(file => ({
    path: file.path,
    role: WS27_SOURCE_ROLE_BY_FILE[file.path] ?? file.role,
    sha256: file.sha256,
    bytes: file.bytes
  }));
  const totalSourceBytes = sourceFileSummaries.reduce((sum, file) => sum + file.bytes, 0);
  const totalStaticBytes = staticFiles.reduce((sum, file) => sum + file.bytes, 0);
  const staticAllowlist = staticFiles.map(file => file.path);

  const manifest = {
    schema: WS27_MANIFEST_SCHEMA,
    version: WS27_MANIFEST_VERSION,
    notice: WS27_NOTICE,
    approvedScope: WS27_APPROVED_SCOPE,
    adapter: 'native-site-spec',
    source: 'site-spec',
    importedZipSeparate: true,
    offlineExport: true,
    approvalRecorded: false,
    publication: false,
    published: false,
    ownerApprovalRequired: true,
    centralServicesRequired: false,
    independentBuild: true,
    specDigest: preview.specDigest,
    planDigest: preview.digest,
    previewDigest: preview.digest,
    identityDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    manifestDigest: preview.manifestDigest,
    sourceAllowlist: WS27_SOURCE_PATHS,
    staticAllowlist,
    sourceArchive: {
      file: WS27_SOURCE_ARCHIVE_FILE,
      format: 'zip-store-v1',
      sha256: sourceArchiveSha256,
      bytes: sourceZipBytes.length
    },
    staticArchive: {
      file: WS27_STATIC_ARCHIVE_FILE,
      format: 'zip-store-v1',
      sha256: staticArchiveSha256,
      bytes: staticZipBytes.length,
      fileCount: staticFiles.length,
      totalBytes: totalStaticBytes
    },
    sourceFileCount: sourceFileSummaries.length,
    sourceTotalBytes: totalSourceBytes,
    engineFileCount: engineFiles.length,
    staticFileCount: staticFiles.length,
    staticTotalBytes: totalStaticBytes,
    limits: WS27_LIMITS,
    contracts: {
      staticZip: 'onboarding/website-zip.mjs extractWebsiteZip',
      staticStaging: 'onboarding/zip-artifacts.mjs stageZip {path, bytes}',
      publication: 'pipeline/publish-site-files.mjs publishSiteFiles (existing, unchanged)',
      publicationFiles: 'public/<path> content entries',
      newPublicationCode: false
    },
    commands: WS27_REPRODUCIBLE_COMMANDS
  };

  return freezeTree({
    schema: WS27_SCHEMA,
    version: WS27_VERSION,
    ok: true,
    notice: WS27_NOTICE,
    approvedScope: WS27_APPROVED_SCOPE,
    adapter: 'native-site-spec',
    source: 'site-spec',
    importedZipSeparate: true,
    offlineExport: true,
    approvalRecorded: false,
    publication: false,
    published: false,
    ownerApprovalRequired: true,
    centralServicesRequired: false,
    independentBuild: true,
    specDigest: preview.specDigest,
    planDigest: preview.digest,
    previewDigest: preview.digest,
    identityDigest,
    contentHash: preview.contentHash,
    buildHash: preview.buildHash,
    manifestDigest: preview.manifestDigest,
    preview,
    sourcePackage: {
      schema: WS27_SOURCE_PACKAGE_SCHEMA,
      version: WS27_SOURCE_PACKAGE_VERSION,
      file: WS27_SOURCE_ARCHIVE_FILE,
      format: 'zip-store-v1',
      files: sourceFileSummaries,
      engineFiles,
      fixedFiles: WS27_SOURCE_FIXED_FILES,
      lockfile: {
        path: 'package-lock.json',
        lockfileVersion: 3,
        dependencies: 0,
        sha256: sha256Hex(sourceMap.get('package-lock.json'))
      },
      commands: WS27_REPRODUCIBLE_COMMANDS,
      archive: {
        bytes: sourceZipBytes,
        sha256: sourceArchiveSha256,
        size: sourceZipBytes.length
      }
    },
    staticBuild: {
      schema: WS27_STATIC_BUILD_SCHEMA,
      version: WS27_STATIC_BUILD_VERSION,
      file: WS27_STATIC_ARCHIVE_FILE,
      format: 'zip-store-v1',
      allowedExtensions: WS27_STATIC_OUTPUT_EXTENSIONS,
      files: staticFiles,
      fileCount: staticFiles.length,
      totalBytes: totalStaticBytes,
      archive: {
        bytes: staticZipBytes,
        sha256: staticArchiveSha256,
        size: staticZipBytes.length
      }
    },
    manifest
  });
}

export function verifyStandaloneExport(options = {}) {
  const opts = readOptions(options, VERIFY_KEYS, 'verifyStandaloneExport');
  if (containsFunction({ ...opts, bundle: undefined })) {
    throw new Ws27Error('callback_not_accepted', 'Structured data only; callback-like values are not accepted');
  }
  if (!isPlainObject(opts.bundle)) {
    throw new Ws27Error('invalid_options', 'A structured standalone bundle is required for verification', [
      makeWs27Error({ code: 'invalid_options', path: 'bundle', message: 'Bundle object is required' })
    ]);
  }
  let fresh;
  try {
    fresh = createStandaloneExport({
      host: opts.host,
      approvedOutput: opts.approvedOutput,
      specJson: opts.specJson,
      preview: opts.preview,
      engineSources: opts.engineSources
    });
  } catch (error) {
    const wrapped = wrapperError(error);
    return freezeDeep({
      schema: WS27_VERIFICATION_SCHEMA,
      version: WS27_VERIFICATION_VERSION,
      ok: false,
      errors: Object.freeze([makeWs27Error({ code: wrapped.code, message: wrapped.message })]),
      formattedErrors: Object.freeze([wrapped.code + ' - ' + wrapped.message]),
      matches: false
    });
  }
  const errors = [];
  const push = (code, path, message) => {
    if (!errors.some(entry => entry.code === code && entry.path === path)) {
      errors.push(makeWs27Error({ code, path, message }));
    }
  };
  const bundle = opts.bundle;
  if (bundle.schema !== WS27_SCHEMA || bundle.version !== WS27_VERSION || bundle.ok !== true) {
    push(EC.manifestMismatch, 'bundle', 'Standalone bundle schema/version is stale or substituted');
  }
  if (bundle.preview?.digest !== fresh.previewDigest) {
    push(EC.stalePreview, 'bundle.preview.digest', 'Bundle preview digest is stale or substituted');
  }
  if (bundle.sourcePackage?.archive?.sha256 !== fresh.sourcePackage.archive.sha256) {
    push(EC.manifestMismatch, 'bundle.sourcePackage.archive.sha256', 'Source archive digest does not match fresh deterministic output');
  }
  if (bundle.staticBuild?.archive?.sha256 !== fresh.staticBuild.archive.sha256) {
    push(EC.manifestMismatch, 'bundle.staticBuild.archive.sha256', 'Static archive digest does not match fresh deterministic output');
  }
  for (const key of ['sourcePackage', 'staticBuild']) {
    if (!bytesEqual(bundle[key]?.archive?.bytes, fresh[key].archive.bytes)) {
      push(EC.outputMismatch, 'bundle.' + key + '.archive.bytes', 'Archive bytes do not match fresh deterministic output');
    }
  }
  if (canonicalJson(bundle.manifest) !== canonicalJson(fresh.manifest)) {
    push(EC.manifestMismatch, 'bundle.manifest', 'Bundle manifest is stale or substituted');
  }
  if (!filesExactlyEqual(bundle.preview?.files, fresh.preview.files)) {
    push(EC.previewContentMismatch, 'bundle.preview.files', 'Bundle preview files do not match exact preview bytes');
  }
  if (!Array.isArray(bundle.staticBuild?.files) || bundle.staticBuild.files.length !== fresh.staticBuild.files.length) {
    push(EC.outputMismatch, 'bundle.staticBuild.files', 'Bundle static files do not match deterministic output');
  } else {
    for (let index = 0; index < fresh.staticBuild.files.length; index += 1) {
      const left = bundle.staticBuild.files[index];
      const right = fresh.staticBuild.files[index];
      if (!isPlainObject(left) || left.path !== right.path || left.sha256 !== right.sha256 ||
        left.bytes !== right.bytes || left.content !== right.content) {
        push(EC.outputMismatch, 'bundle.staticBuild.files[' + index + ']', 'Bundle static file is stale or tampered');
      }
    }
  }
  const frozenErrors = Object.freeze(errors);
  return freezeDeep({
    schema: WS27_VERIFICATION_SCHEMA,
    version: WS27_VERIFICATION_VERSION,
    ok: frozenErrors.length === 0,
    errors: frozenErrors,
    formattedErrors: formatWs27Errors(frozenErrors),
    matches: frozenErrors.length === 0,
    specDigest: fresh.specDigest,
    contentHash: fresh.contentHash,
    buildHash: fresh.buildHash,
    sourceArchiveSha256: fresh.sourcePackage.archive.sha256,
    staticArchiveSha256: fresh.staticBuild.archive.sha256
  });
}

export function exportApprovedStandalone(options = {}) {
  const opts = readOptions(options, EXPORT_KEYS, 'exportApprovedStandalone');
  if (typeof opts.sink !== 'function') {
    throw new Ws27Error('invalid_options', 'An explicit trusted export sink function is required', [
      makeWs27Error({ code: 'invalid_options', path: 'sink', message: 'Export sink function is required' })
    ]);
  }
  const inspectable = {
    host: opts.host,
    approvedOutput: opts.approvedOutput,
    specJson: opts.specJson,
    preview: opts.preview,
    engineSources: opts.engineSources
  };
  if (containsFunction(inspectable)) {
    throw new Ws27Error('callback_not_accepted', 'Structured data only; callback-like values are not accepted');
  }
  const sink = opts.sink;
  let bundle;
  try {
    bundle = createStandaloneExport({
      host: opts.host,
      approvedOutput: opts.approvedOutput,
      specJson: opts.specJson,
      preview: opts.preview,
      engineSources: opts.engineSources
    });
  } catch (error) {
    throw wrapGateError(error);
  }
  try {
    return exportApprovedModular({
      host: opts.host,
      approvedOutput: opts.approvedOutput,
      specJson: resolveSpecJson(opts),
      preview: opts.preview ?? bundle.preview,
      sink: freshFiles => {
        if (!filesExactlyEqual(freshFiles, bundle.preview.files)) {
          throw new Ws27Error('preview_content_mismatch',
            'Fresh approved export files do not match the standalone exact preview');
        }
        return sink(bundle);
      }
    });
  } catch (error) {
    throw wrapGateError(error);
  }
}

export function toStaticZipImportFiles(bundle) {
  if (!isPlainObject(bundle) || !Array.isArray(bundle.staticBuild?.files)) {
    throw new Ws27Error('invalid_options', 'A standalone bundle with static files is required');
  }
  const encoderLocal = new TextEncoder();
  const files = bundle.staticBuild.files.map(file => {
    const pathError = pathSafetyError(file.path);
    if (pathError) throw new Ws27Error(pathError.code, pathError.message);
    if (typeof file.content !== 'string' || sha256Hex(file.content) !== file.sha256 ||
      byteLength(file.content) !== file.bytes) {
      throw new Ws27Error(EC.outputMismatch, 'Standalone static file does not match its pinned hash');
    }
    return Object.freeze({ path: file.path, bytes: encoderLocal.encode(file.content) });
  });
  return Object.freeze(files.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}

export function toPublicationFiles(bundle) {
  if (!isPlainObject(bundle) || !Array.isArray(bundle.staticBuild?.files)) {
    throw new Ws27Error('invalid_options', 'A standalone bundle with static files is required');
  }
  return Object.freeze(bundle.staticBuild.files
    .map(file => {
      const pathError = pathSafetyError(file.path);
      if (pathError) throw new Ws27Error(pathError.code, pathError.message);
      return Object.freeze({ path: 'public/' + file.path, content: file.content });
    })
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}

export function standaloneValidationSummary(files, kind = 'static') {
  return kind === 'source'
    ? validateStandaloneSourceFiles(files)
    : validateStandaloneOutputFiles(files);
}

export { validateStandaloneOutputFiles, validateStandaloneSourceFiles };
export const WS27_STANDALONE_DEPENDENCIES = WS27_DEPENDENCIES;
export const WS27_STANDALONE_SCOPE = WS27_SCOPE;
