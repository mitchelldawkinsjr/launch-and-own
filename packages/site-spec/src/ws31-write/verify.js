// WS31 Node-only bundle verifier (M6 hub #313, work thread #420).
//
// Read-only verification of a generated owner review bundle. Re-validates the
// handoff digest, exact commit, release-matrix pin, registry, example manifest,
// rendered Markdown, preview/source example files and archive bytes. Refuses
// stale or substituted evidence without writing files or invoking providers.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonicalJson } from '../ws23-verify/shared.js';
import { readStoreZip } from '../ws27-standalone/index.js';
import {
  WS31_ERROR_CODES,
  WS31_RELEASE_MATRIX_PATH,
  WS31_VALIDATION_SCHEMA,
  WS31_VALIDATION_VERSION
} from './contract.js';
import { renderWs31HandoffMarkdown, validateWs31Handoff } from './handoff.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SAFE_RELATIVE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\)[A-Za-z0-9._/-]+$/;

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function errorRow(code, path, message) {
  return { code, path, message };
}

function formatErrors(errors) {
  return errors.map(entry =>
    (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message);
}

function readHeadCommit(root) {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function walkFiles(root, current = root, found = []) {
  let entries;
  try {
    entries = await readdir(current, { withFileTypes: true });
  } catch {
    return found;
  }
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

async function readOptionalJson(path, errors, code, label) {
  try {
    return await readJson(path);
  } catch {
    errors.push(errorRow(code, label, 'Required JSON artifact is missing or invalid: ' + label));
    return null;
  }
}

export async function verifyWs31Bundle(options = {}) {
  const allowed = new Set([
    'directory',
    'root',
    'expectedCommit',
    'expectedMatrixSha256',
    'expectedHandoffDigest',
    'expectedRegistryDigest'
  ]);
  const errors = [];
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return {
      schema: WS31_VALIDATION_SCHEMA,
      version: WS31_VALIDATION_VERSION,
      ok: false,
      bundleVerified: false,
      manifestVerified: false,
      errors: [errorRow(WS31_ERROR_CODES.invalidOptions, 'options', 'verifyWs31Bundle options must be an object')],
      formattedErrors: ['options: invalid_options - verifyWs31Bundle options must be an object']
    };
  }
  for (const key of Object.keys(options)) {
    if (!allowed.has(key)) {
      errors.push(errorRow(WS31_ERROR_CODES.unknownOption, 'options.' + key, 'Unknown verifyWs31Bundle option'));
    }
  }
  const directory = typeof options.directory === 'string' && options.directory.trim().length > 0
    ? resolve(options.directory)
    : null;
  if (!directory) {
    errors.push(errorRow(WS31_ERROR_CODES.bundleInvalid, 'directory', 'A bundle directory is required'));
  }
  const root = options.root ? resolve(options.root) : ROOT;

  let handoff = null;
  let handoffValid = null;
  let manifestOk = false;
  let filesChecked = 0;
  let expectedCommit = typeof options.expectedCommit === 'string' ? options.expectedCommit : null;
  let expectedMatrixSha256 = typeof options.expectedMatrixSha256 === 'string'
    ? options.expectedMatrixSha256
    : null;

  if (directory) {
    try {
      const matrixBytes = await readFile(join(root, WS31_RELEASE_MATRIX_PATH));
      if (!expectedMatrixSha256) expectedMatrixSha256 = sha256Bytes(matrixBytes);
    } catch {
      if (!expectedMatrixSha256) {
        errors.push(errorRow('matrix_unavailable', 'root.' + WS31_RELEASE_MATRIX_PATH,
          'Could not read the release matrix file for digest verification'));
      }
    }
    if (!expectedCommit) {
      try {
        expectedCommit = readHeadCommit(root);
      } catch {
        errors.push(errorRow(WS31_ERROR_CODES.gitCommitUnavailable, 'root',
          'Could not resolve the exact Git HEAD commit for verification'));
      }
    }

    handoff = await readOptionalJson(join(directory, 'handoff.json'), errors,
      WS31_ERROR_CODES.bundleFileMissing, 'handoff.json');
    if (handoff) {
      handoffValid = validateWs31Handoff(handoff, {
        expectedCommit: expectedCommit ?? undefined,
        expectedMatrixSha256: expectedMatrixSha256 ?? undefined,
        expectedHandoffDigest: options.expectedHandoffDigest,
        expectedRegistryDigest: options.expectedRegistryDigest
      });
      for (const entry of handoffValid.errors) errors.push(entry);
    }

    const manifestPath = join(directory, 'examples', 'example-manifest.json');
    const manifest = await readOptionalJson(manifestPath, errors,
      WS31_ERROR_CODES.bundleFileMissing, 'examples/example-manifest.json');
    if (manifest && handoff) {
      if (manifest.schema !== 'launch-and-own/ws31-example-manifest' ||
        manifest.version !== 1 ||
        manifest.handoffDigest !== handoff.handoffDigest ||
        manifest.exactCommit !== handoff.exactCommit ||
        manifest.registryDigest !== handoff.registryDigest ||
        manifest.previewDigest !== handoff.previewExample?.previewDigest ||
        manifest.sourceArchiveSha256 !== handoff.sourceExample?.sourceArchive?.sha256 ||
        manifest.staticArchiveSha256 !== handoff.sourceExample?.staticArchive?.sha256 ||
        !Array.isArray(manifest.files) || manifest.files.length === 0) {
        errors.push(errorRow('bundle_manifest_mismatch', 'examples/example-manifest.json',
          'Example manifest does not match the handoff digest, commit or example evidence'));
      } else {
        manifestOk = true;
        const manifestPaths = new Set();
        for (const entry of manifest.files) {
          if (!entry || typeof entry.path !== 'string' ||
            !SAFE_RELATIVE_PATH.test(entry.path) ||
            typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
            !Number.isInteger(entry.bytes) || entry.bytes < 0) {
            errors.push(errorRow(WS31_ERROR_CODES.bundleInvalid, 'examples/example-manifest.json',
              'Example manifest contains an invalid file entry'));
            manifestOk = false;
            continue;
          }
          manifestPaths.add(entry.path);
          let bytes;
          try {
            bytes = await readFile(join(directory, entry.path));
          } catch {
            errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, entry.path,
              'Bundle file listed in the example manifest is missing'));
            manifestOk = false;
            continue;
          }
          filesChecked += 1;
          if (sha256Bytes(bytes) !== entry.sha256 || bytes.byteLength !== entry.bytes) {
            errors.push(errorRow(WS31_ERROR_CODES.bundleFileMismatch, entry.path,
              'Bundle file bytes do not match the example manifest hash/size'));
            manifestOk = false;
          }
        }
        const actual = await walkFiles(directory);
        const actualFiles = actual.filter(entry => entry.kind === 'file').map(entry => entry.path);
        for (const entry of actual) {
          if (entry.kind !== 'file') {
            errors.push(errorRow(WS31_ERROR_CODES.bundleInvalid, entry.path,
              'Bundle contains a symlink or unsupported entry'));
            manifestOk = false;
          }
        }
        const expectedFiles = new Set([...manifestPaths, 'examples/example-manifest.json']);
        for (const path of actualFiles) {
          if (!expectedFiles.has(path)) {
            errors.push(errorRow(WS31_ERROR_CODES.bundleFileMismatch, path,
              'Bundle contains an unexpected file not listed in the example manifest'));
            manifestOk = false;
          }
        }
        for (const path of expectedFiles) {
          if (!actualFiles.includes(path)) {
            errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, path,
              'Bundle is missing a required manifest artifact'));
            manifestOk = false;
          }
        }
      }
    } else if (manifest && !handoff) {
      manifestOk = false;
    }

    if (handoff) {
      // Markdown must be the deterministic rendering of the handoff.
      try {
        const markdown = await readFile(join(directory, 'handoff.md'), 'utf8');
        if (markdown !== renderWs31HandoffMarkdown(handoff)) {
          errors.push(errorRow('bundle_markdown_mismatch', 'handoff.md',
            'handoff.md does not match the deterministic render of handoff.json'));
        }
      } catch {
        errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, 'handoff.md', 'handoff.md is missing'));
      }
      const registry = await readOptionalJson(join(directory, 'registry.json'), errors,
        WS31_ERROR_CODES.bundleFileMissing, 'registry.json');
      if (registry && canonicalJson(registry) !== canonicalJson(handoff.registry)) {
        errors.push(errorRow('bundle_registry_mismatch', 'registry.json',
          'registry.json does not match the handoff registry'));
      }
      const compatibility = await readOptionalJson(join(directory, 'reports/compatibility.json'), errors,
        WS31_ERROR_CODES.bundleFileMissing, 'reports/compatibility.json');
      if (compatibility && canonicalJson(compatibility) !== canonicalJson(handoff.compatibility)) {
        errors.push(errorRow('bundle_compatibility_mismatch', 'reports/compatibility.json',
          'compatibility report does not match the handoff'));
      }
      const performance = await readOptionalJson(join(directory, 'reports/performance.json'), errors,
        WS31_ERROR_CODES.bundleFileMissing, 'reports/performance.json');
      if (performance && canonicalJson(performance) !== canonicalJson(handoff.performance)) {
        errors.push(errorRow('bundle_performance_mismatch', 'reports/performance.json',
          'performance report does not match the handoff'));
      }

      // Preview manifest bytes and binding fields must match the handoff.
      try {
        const manifestBytes = await readFile(join(directory, 'examples/preview-manifest.json'));
        let previewManifest = null;
        try {
          previewManifest = JSON.parse(manifestBytes.toString('utf8'));
        } catch {
          previewManifest = null;
        }
        const mappedFiles = Array.isArray(previewManifest?.files)
          ? previewManifest.files.map(file => ({
            path: file.path,
            localPath: file.localPath,
            sha256: file.sha256,
            bytes: file.bytes
          }))
          : null;
        const expectedFiles = (handoff.previewExample?.files ?? []).map(file => ({
          path: file.path,
          localPath: file.localPath,
          sha256: file.sha256,
          bytes: file.bytes
        }));
        if (sha256Bytes(manifestBytes) !== handoff.previewExample?.previewManifestSha256 ||
          !previewManifest ||
          previewManifest.specDigest !== handoff.previewExample?.specDigest ||
          previewManifest.planDigest !== handoff.previewExample?.planDigest ||
          previewManifest.identityDigest !== handoff.previewExample?.identityDigest ||
          previewManifest.contentHash !== handoff.previewExample?.contentHash ||
          previewManifest.buildHash !== handoff.previewExample?.buildHash ||
          canonicalJson(mappedFiles) !== canonicalJson(expectedFiles)) {
          errors.push(errorRow('bundle_preview_mismatch', 'examples/preview-manifest.json',
            'Preview manifest does not match the handoff preview example'));
        }
      } catch {
        errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, 'examples/preview-manifest.json',
          'Preview manifest is missing'));
      }

      // Exact preview example files on disk must equal the handoff content.
      if (Array.isArray(handoff.previewExample?.files)) {
        for (const file of handoff.previewExample.files) {
          if (!file || typeof file.localPath !== 'string' || !SAFE_RELATIVE_PATH.test(file.localPath)) {
            errors.push(errorRow(WS31_ERROR_CODES.bundleInvalid, 'examples/preview',
              'Preview example contains an unsafe path'));
            continue;
          }
          const diskPath = 'examples/preview/' + file.localPath;
          try {
            const bytes = await readFile(join(directory, diskPath));
            const text = bytes.toString('utf8');
            if (sha256Bytes(bytes) !== file.sha256 ||
              bytes.byteLength !== file.bytes ||
              text !== file.content) {
              errors.push(errorRow('bundle_preview_mismatch', diskPath,
                'Preview example file does not match the handoff content/hash'));
            }
          } catch {
            errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, diskPath,
              'Preview example file is missing'));
          }
        }
      }

      // Extracted source files and both ZIP archives must equal the handoff.
      if (Array.isArray(handoff.sourceExample?.sourceArchive?.entries)) {
        for (const entry of handoff.sourceExample.sourceArchive.entries) {
          if (!entry || typeof entry.path !== 'string' || !SAFE_RELATIVE_PATH.test(entry.path)) {
            errors.push(errorRow(WS31_ERROR_CODES.bundleInvalid, 'examples/source',
              'Source example contains an unsafe path'));
            continue;
          }
          const diskPath = 'examples/source/' + entry.path;
          try {
            const bytes = await readFile(join(directory, diskPath));
            if (sha256Bytes(bytes) !== entry.sha256 || bytes.byteLength !== entry.bytes) {
              errors.push(errorRow('bundle_source_mismatch', diskPath,
                'Extracted source file does not match the handoff source entry'));
            }
          } catch {
            errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, diskPath,
              'Extracted source file is missing'));
          }
        }
      }
      for (const [relativePath, expected] of [
        ['examples/site-source.zip', handoff.sourceExample?.sourceArchive],
        ['examples/site-static.zip', handoff.sourceExample?.staticArchive]
      ]) {
        if (!expected || typeof expected.sha256 !== 'string') continue;
        try {
          const bytes = await readFile(join(directory, relativePath));
          if (sha256Bytes(bytes) !== expected.sha256 || bytes.byteLength !== expected.bytes) {
            errors.push(errorRow('bundle_archive_mismatch', relativePath,
              'Archive file does not match the handoff archive hash/size'));
          }
          let entries;
          try {
            entries = readStoreZip(bytes);
          } catch {
            errors.push(errorRow('bundle_archive_invalid', relativePath, 'Archive is invalid'));
            continue;
          }
          const actualEntries = entries
            .map(entry => ({
              path: entry.path,
              sha256: sha256Bytes(entry.bytes),
              bytes: entry.bytes.byteLength
            }))
            .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
          const expectedEntries = (expected.entries ?? [])
            .map(entry => ({ path: entry.path, sha256: entry.sha256, bytes: entry.bytes }))
            .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
          if (canonicalJson(actualEntries) !== canonicalJson(expectedEntries)) {
            errors.push(errorRow('bundle_archive_mismatch', relativePath,
              'Archive entries do not match the handoff archive manifest'));
          }
        } catch {
          errors.push(errorRow(WS31_ERROR_CODES.bundleFileMissing, relativePath,
            'Archive file is missing'));
        }
      }
    }
  }

  const formattedErrors = formatErrors(errors);
  return {
    schema: WS31_VALIDATION_SCHEMA,
    version: WS31_VALIDATION_VERSION,
    ok: errors.length === 0,
    bundleVerified: errors.length === 0,
    manifestVerified: manifestOk && errors.length === 0,
    bundleDirectory: directory,
    filesChecked,
    handoffDigest: handoff?.handoffDigest ?? null,
    exactCommit: handoff?.exactCommit ?? null,
    expectedCommit: expectedCommit ?? null,
    expectedMatrixSha256: expectedMatrixSha256 ?? null,
    approvalRecorded: false,
    ownerAcceptanceRecorded: false,
    productionReady: false,
    errors,
    formattedErrors
  };
}
