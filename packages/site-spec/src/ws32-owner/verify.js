// WS32 Node-only decision bundle verifier (M6 hub #313, work thread #421).
//
// Verifies a brand-new WS32 review/decision bundle directory: manifest hashes,
// no extra/symlink files, deterministic Markdown, exact review/record digests,
// exact commit, release-matrix pin and optional live re-review of the exact
// WS31 artifact. Performs no network, provider, deployment or matrix write.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { canonicalJson } from '../ws23-verify/shared.js';
import {
  WS32_EFFECTS_POLICY,
  WS32_ERROR_CODES,
  WS32_NOTICE,
  WS32_RELEASE_MATRIX_PATH,
  WS32_VALIDATION_SCHEMA,
  WS32_VALIDATION_VERSION
} from './contract.js';
import {
  renderWs32DecisionMarkdown,
  renderWs32ReviewMarkdown,
  validateWs32DecisionRecord,
  validateWs32Review
} from './gate.js';
import { reviewWs32Artifact } from './runner.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SAFE_RELATIVE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\)[A-Za-z0-9._/-]+$/;
const sha256Bytes = bytes => createHash('sha256').update(bytes).digest('hex');

function errorRow(code, path, message) {
  return { code, path, message };
}

function finalize(errors, extra = {}) {
  const list = errors.map(entry => ({
    code: typeof entry?.code === 'string' && entry.code.length > 0 ? entry.code : 'ws32_bundle_error',
    path: typeof entry?.path === 'string' ? entry.path : '',
    message: typeof entry?.message === 'string' && entry.message.length > 0 ? entry.message : 'WS32 bundle verification error'
  }));
  return {
    schema: WS32_VALIDATION_SCHEMA,
    version: WS32_VALIDATION_VERSION,
    ok: list.length === 0,
    bundleVerified: list.length === 0,
    ...extra,
    errors: list,
    formattedErrors: list.map(entry => (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message)
  };
}

function readHead(root) {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

async function walkBundle(directory) {
  const found = [];
  async function walk(current, prefix) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const relative = prefix ? prefix + '/' + entry.name : entry.name;
      const full = join(current, entry.name);
      const info = await lstat(full);
      if (info.isSymbolicLink()) {
        found.push({ path: relative, kind: 'symlink', full });
      } else if (info.isDirectory()) {
        await walk(full, relative);
      } else if (info.isFile()) {
        found.push({ path: relative, kind: 'file', full });
      } else {
        found.push({ path: relative, kind: 'other', full });
      }
    }
  }
  await walk(directory, '');
  return found;
}

async function readJsonArtifact(path, errors, label) {
  try {
    const text = await readFile(path, 'utf8');
    return JSON.parse(text);
  } catch {
    errors.push(errorRow(WS32_ERROR_CODES.bundleFileMissing, label, 'Required WS32 bundle artifact is missing or invalid: ' + label));
    return null;
  }
}

export async function verifyWs32DecisionBundle(options = {}) {
  const errors = [];
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return finalize([errorRow(WS32_ERROR_CODES.invalidOptions, 'options', 'verifyWs32DecisionBundle options must be an object')]);
  }
  const allowed = new Set([
    'directory',
    'root',
    'bundleDirectory',
    'handoffPath',
    'expectedCommit',
    'expectedMatrixSha256',
    'expectedReviewDigest',
    'expectedHandoffDigest',
    'expectedRecordDigest'
  ]);
  for (const key of Object.keys(options)) {
    if (!allowed.has(key)) errors.push(errorRow(WS32_ERROR_CODES.unknownOption, 'options.' + key, 'Unknown verifyWs32DecisionBundle option'));
  }
  const hasBundle = typeof options.bundleDirectory === 'string' && options.bundleDirectory.trim().length > 0;
  const hasHandoff = typeof options.handoffPath === 'string' && options.handoffPath.trim().length > 0;
  if (hasBundle && hasHandoff) {
    errors.push(errorRow(WS32_ERROR_CODES.artifactConflict, 'options', 'verify accepts either bundleDirectory or handoffPath, not both'));
  }
  const directory = typeof options.directory === 'string' && options.directory.trim().length > 0
    ? resolve(options.directory)
    : null;
  if (!directory) errors.push(errorRow(WS32_ERROR_CODES.bundleInvalid, 'directory', 'A WS32 decision bundle directory is required'));
  const root = typeof options.root === 'string' && options.root.length > 0 ? resolve(options.root) : ROOT;
  let expectedCommit = typeof options.expectedCommit === 'string' && options.expectedCommit.length > 0
    ? options.expectedCommit
    : null;
  let expectedMatrixSha256 = typeof options.expectedMatrixSha256 === 'string' && options.expectedMatrixSha256.length > 0
    ? options.expectedMatrixSha256
    : null;
  if (!expectedCommit) {
    try {
      expectedCommit = readHead(root);
    } catch {
      errors.push(errorRow(WS32_ERROR_CODES.gitCommitUnavailable, 'root', 'Could not resolve the exact Git HEAD commit for verification'));
    }
  }
  if (!expectedMatrixSha256) {
    try {
      expectedMatrixSha256 = sha256Bytes(await readFile(join(root, WS32_RELEASE_MATRIX_PATH)));
    } catch {
      errors.push(errorRow('matrix_unavailable', 'root.' + WS32_RELEASE_MATRIX_PATH, 'Could not read the live release matrix for digest verification'));
    }
  }

  let review = null;
  let record = null;
  let manifest = null;
  let manifestOk = false;
  let recordVerified = false;
  let filesChecked = 0;
  let fileBuffers = new Map();

  if (directory) {
    let walked;
    try {
      walked = await walkBundle(directory);
    } catch {
      errors.push(errorRow(WS32_ERROR_CODES.bundleInvalid, 'directory', 'Could not read the WS32 decision bundle directory'));
      walked = null;
    }
    if (walked) {
      for (const entry of walked) {
        if (entry.kind !== 'file') {
          errors.push(errorRow(WS32_ERROR_CODES.bundleInvalid, entry.path, 'WS32 bundle contains a symlink or unsupported entry'));
          continue;
        }
        if (!SAFE_RELATIVE_PATH.test(entry.path)) {
          errors.push(errorRow(WS32_ERROR_CODES.bundleInvalid, entry.path, 'WS32 bundle contains an unsafe path'));
          continue;
        }
        try {
          fileBuffers.set(entry.path, await readFile(entry.full));
        } catch {
          errors.push(errorRow(WS32_ERROR_CODES.bundleFileMissing, entry.path, 'Could not read WS32 bundle file'));
        }
      }
      for (const required of ['review.json', 'review.md', 'decision-record.json', 'decision-record.md', 'manifest.json']) {
        if (!fileBuffers.has(required)) {
          errors.push(errorRow(WS32_ERROR_CODES.bundleFileMissing, required, 'WS32 decision bundle is missing required file: ' + required));
        }
      }
      review = await readJsonArtifact(join(directory, 'review.json'), errors, 'review.json');
      record = await readJsonArtifact(join(directory, 'decision-record.json'), errors, 'decision-record.json');
      manifest = await readJsonArtifact(join(directory, 'manifest.json'), errors, 'manifest.json');

      if (review) {
        const reviewValidation = validateWs32Review(review, {
          expectedCommit,
          expectedMatrixSha256,
          expectedReviewDigest: options.expectedReviewDigest,
          expectedHandoffDigest: options.expectedHandoffDigest
        });
        for (const entry of reviewValidation.errors) {
          errors.push(errorRow(entry.code, 'review.json' + (entry.path ? ':' + entry.path : ''), entry.message));
        }
      }
      if (record) {
        const recordValidation = validateWs32DecisionRecord(record, {
          review,
          expectedCommit,
          expectedMatrixSha256,
          expectedReviewDigest: options.expectedReviewDigest,
          expectedHandoffDigest: options.expectedHandoffDigest,
          expectedRecordDigest: options.expectedRecordDigest
        });
        recordVerified = recordValidation.ok === true;
        for (const entry of recordValidation.errors) {
          errors.push(errorRow(entry.code, 'decision-record.json' + (entry.path ? ':' + entry.path : ''), entry.message));
        }
      }

      if (review && fileBuffers.has('review.md')) {
        const markdown = fileBuffers.get('review.md').toString('utf8');
        if (markdown !== renderWs32ReviewMarkdown(review)) {
          errors.push(errorRow('bundle_review_markdown_mismatch', 'review.md', 'review.md does not match the deterministic render of review.json'));
        }
      }
      if (record && fileBuffers.has('decision-record.md')) {
        const markdown = fileBuffers.get('decision-record.md').toString('utf8');
        if (markdown !== renderWs32DecisionMarkdown(record)) {
          errors.push(errorRow('bundle_record_markdown_mismatch', 'decision-record.md', 'decision-record.md does not match the deterministic render of decision-record.json'));
        }
      }

      if (manifest) {
        const expectedPaths = ['review.json', 'review.md', 'decision-record.json', 'decision-record.md'];
        const manifestValidShape =
          manifest.schema === 'launch-and-own/ws32-decision-bundle-manifest' &&
          manifest.version === 1 &&
          manifest.notice === WS32_NOTICE &&
          typeof manifest.exactCommit === 'string' &&
          typeof manifest.handoffDigest === 'string' &&
          typeof manifest.reviewDigest === 'string' &&
          typeof manifest.recordDigest === 'string' &&
          typeof manifest.decision === 'string' &&
          typeof manifest.approved === 'boolean' &&
          typeof manifest.releaseIssueRequested === 'boolean' &&
          manifest.releaseIssueCreated === false &&
          Array.isArray(manifest.files) &&
          manifest.files.length === expectedPaths.length;
        if (!manifestValidShape) {
          errors.push(errorRow('bundle_manifest_invalid', 'manifest.json', 'manifest.json does not match the WS32 decision bundle manifest contract'));
        } else {
          const listedPaths = manifest.files.map(entry => entry?.path);
          if (canonicalJson([...listedPaths].sort()) !== canonicalJson([...expectedPaths].sort())) {
            errors.push(errorRow('bundle_manifest_file_list_mismatch', 'manifest.json', 'manifest.json must list exactly the four WS32 bundle artifacts'));
          }
          for (const entry of manifest.files) {
            if (!entry || typeof entry.path !== 'string' || !SAFE_RELATIVE_PATH.test(entry.path) ||
              typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
              !Number.isInteger(entry.bytes) || entry.bytes < 0) {
              errors.push(errorRow(WS32_ERROR_CODES.bundleInvalid, 'manifest.json', 'manifest.json contains an invalid file entry'));
              continue;
            }
            const bytes = fileBuffers.get(entry.path);
            if (!bytes) {
              errors.push(errorRow(WS32_ERROR_CODES.bundleFileMissing, entry.path, 'Bundle file listed in manifest.json is missing'));
              continue;
            }
            filesChecked += 1;
            if (sha256Bytes(bytes) !== entry.sha256 || bytes.byteLength !== entry.bytes) {
              errors.push(errorRow(WS32_ERROR_CODES.bundleFileMismatch, entry.path, 'Bundle file bytes do not match manifest.json hash/size'));
            }
          }
          const expectedAllFiles = [...expectedPaths, 'manifest.json'].sort();
          const actualFiles = [...fileBuffers.keys()].sort();
          for (const path of actualFiles) {
            if (!expectedAllFiles.includes(path)) {
              errors.push(errorRow(WS32_ERROR_CODES.bundleFileMismatch, path, 'WS32 bundle contains an unexpected file not listed in manifest.json'));
            }
          }
          if (record) {
            if (manifest.exactCommit !== record.exactCommit ||
              manifest.handoffDigest !== record.artifact?.handoffDigest ||
              manifest.reviewDigest !== record.reviewDigest ||
              manifest.recordDigest !== record.recordDigest ||
              manifest.decision !== record.decision ||
              manifest.approved !== record.approved ||
              manifest.releaseIssueRequested !== (record.releaseIssue?.requestedByOwner === true) ||
              manifest.releaseIssueCreated !== false) {
              errors.push(errorRow('bundle_manifest_mismatch', 'manifest.json', 'manifest.json bindings do not match the exact decision record'));
            } else {
              manifestOk = true;
            }
          }
        }
      }
    }

    if (review && (hasBundle || hasHandoff)) {
      try {
        const fresh = await reviewWs32Artifact({
          root,
          bundleDirectory: hasBundle ? options.bundleDirectory : undefined,
          handoffPath: hasHandoff ? options.handoffPath : undefined,
          expectedCommit
        });
        if (!fresh.ok) {
          errors.push(errorRow('artifact_review_failed', 'artifact', 'Live re-review of the exact WS31 artifact is blocked'));
        } else if (canonicalJson(fresh) !== canonicalJson(review)) {
          errors.push(errorRow(WS32_ERROR_CODES.staleOrSubstitutedReview, 'review.json', 'Recorded review does not match the live review of the exact WS31 artifact'));
        }
      } catch (error) {
        errors.push(errorRow(typeof error?.code === 'string' ? error.code : WS32_ERROR_CODES.artifactInvalid,
          'artifact', typeof error?.message === 'string' ? error.message.slice(0, 300) : 'Exact WS31 artifact verification failed'));
      }
    }
  }

  const result = finalize(errors, {
    bundleVerified: errors.length === 0,
    manifestVerified: manifestOk && errors.length === 0,
    recordVerified: recordVerified && errors.length === 0,
    bundleDirectory: directory,
    filesChecked,
    exactCommit: review?.exactCommit ?? record?.exactCommit ?? null,
    expectedCommit: expectedCommit ?? null,
    expectedMatrixSha256: expectedMatrixSha256 ?? null,
    handoffDigest: review?.artifact?.handoffDigest ?? record?.artifact?.handoffDigest ?? null,
    reviewDigest: review?.reviewDigest ?? record?.reviewDigest ?? null,
    recordDigest: record?.recordDigest ?? null,
    decision: record?.decision ?? null,
    approved: record?.approved === true && errors.length === 0,
    ownerDecisionRecorded: Boolean(record) && errors.length === 0,
    releaseIssueRequested: record?.releaseIssue?.requestedByOwner === true,
    releaseIssueCreated: false,
    productionReady: false,
    effects: JSON.parse(JSON.stringify(WS32_EFFECTS_POLICY))
  });
  return result;
}
