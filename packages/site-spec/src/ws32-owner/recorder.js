// WS32 Node-only decision recorder and new-directory writer (M6 hub #313,
// work thread #421).
//
// Re-verifies the exact WS31 artifact and live WS32 review, validates the
// separate owner-supplied decision, and records it only in memory or in a
// brand-new local output directory. It never overwrites existing files, edits
// the repository/release matrix, creates a release issue, calls a provider,
// deploys, spends or broadens OAuth scopes.

import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { canonicalJson } from '../ws23-verify/shared.js';
import {
  WS32_DECISION_RECORD_SCHEMA,
  WS32_ERROR_CODES,
  WS32_NOTICE,
  WS32_RECORD_WRITE_SCHEMA,
  WS32_RECORD_WRITE_VERSION,
  WS32_REVIEW_SCHEMA
} from './contract.js';
import {
  buildWs32DecisionRecord,
  renderWs32DecisionMarkdown,
  renderWs32ReviewMarkdown,
  validateWs32DecisionRecord,
  validateWs32OwnerDecision,
  validateWs32Review
} from './gate.js';
import { reviewWs32Artifact } from './runner.js';

const encoder = new TextEncoder();
const sha256Bytes = bytes => createHash('sha256').update(bytes).digest('hex');
const jsonBytes = value => encoder.encode(JSON.stringify(value, null, 2) + '\n');
const textBytes = value => encoder.encode(value);

function makeError(code, message, detail = null) {
  const error = new Error(message);
  error.code = code;
  if (detail !== null) error.detail = detail;
  return error;
}

function mapValidationCode(validation, fallback) {
  const text = validation?.formattedErrors?.join('\n') ?? '';
  if (/stale_review_digest/.test(text)) return WS32_ERROR_CODES.staleReviewDigest;
  if (/stale_handoff_digest/.test(text)) return WS32_ERROR_CODES.staleHandoffDigest;
  if (/stale_commit/.test(text)) return WS32_ERROR_CODES.staleCommit;
  if (/stale_matrix_digest/.test(text)) return WS32_ERROR_CODES.staleMatrixDigest;
  return fallback;
}

export async function assertNewWs32OutputDirectory(outputDirectory) {
  const target = resolve(outputDirectory);
  try {
    await lstat(target);
    throw makeError(WS32_ERROR_CODES.outputExists, 'Output directory already exists; choose a new path');
  } catch (error) {
    if (error && error.code === WS32_ERROR_CODES.outputExists) throw error;
    if (error && error.code !== 'ENOENT') throw error;
  }
  try {
    const parent = await stat(dirname(target));
    if (!parent.isDirectory()) {
      throw makeError(WS32_ERROR_CODES.outputParentMissing, 'Output parent is not a directory');
    }
  } catch (error) {
    if (error && error.code === WS32_ERROR_CODES.outputParentMissing) throw error;
    throw makeError(WS32_ERROR_CODES.outputParentMissing, 'Output parent directory does not exist');
  }
  return target;
}

async function readJsonFile(path, code, label) {
  let text;
  try {
    text = await readFile(resolve(path), 'utf8');
  } catch {
    throw makeError(code, 'Could not read ' + label);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw makeError(code, label + ' is not valid JSON');
  }
}

export async function writeWs32ReviewPacket(options = {}) {
  const review = options.review;
  const validation = validateWs32Review(review);
  if (!validation.ok) {
    throw makeError(WS32_ERROR_CODES.invalidReview,
      'Refusing to write an invalid WS32 review: ' + validation.formattedErrors.slice(0, 3).join('; '),
      validation);
  }
  const root = await assertNewWs32OutputDirectory(options.outputDirectory);
  const files = [
    { path: 'review.json', bytes: jsonBytes(review) },
    { path: 'review.md', bytes: textBytes(renderWs32ReviewMarkdown(review)) }
  ];
  const written = [];
  let created = false;
  try {
    await mkdir(root);
    created = true;
    for (const file of files) {
      const destination = join(root, file.path);
      await writeFile(destination, file.bytes, { flag: 'wx' });
      written.push({ path: file.path, sha256: sha256Bytes(file.bytes), bytes: file.bytes.byteLength });
    }
  } catch (error) {
    if (created) await rm(root, { recursive: true, force: true }).catch(() => {});
    if (error && typeof error.code === 'string' && error.code.startsWith('ws32_')) throw error;
    throw makeError(WS32_ERROR_CODES.outputWriteFailed, 'Could not write the WS32 review packet');
  }
  return {
    schema: WS32_RECORD_WRITE_SCHEMA,
    version: WS32_RECORD_WRITE_VERSION,
    kind: 'review-packet',
    ok: true,
    directory: root,
    reviewDigest: review.reviewDigest,
    exactCommit: review.exactCommit,
    handoffDigest: review.artifact.handoffDigest,
    files: written
  };
}

export async function recordWs32Decision(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw makeError(WS32_ERROR_CODES.invalidOptions, 'recordWs32Decision options must be an object');
  }
  const allowed = new Set([
    'root',
    'bundleDirectory',
    'handoffPath',
    'reviewPath',
    'review',
    'decisionPath',
    'ownerDecision',
    'outputDirectory',
    'expectedCommit',
    'expectedHandoffDigest',
    'expectedReviewDigest'
  ]);
  for (const key of Object.keys(options)) {
    if (!allowed.has(key)) throw makeError(WS32_ERROR_CODES.unknownOption, 'Unknown recordWs32Decision option');
  }
  const hasBundle = typeof options.bundleDirectory === 'string' && options.bundleDirectory.trim().length > 0;
  const hasHandoff = typeof options.handoffPath === 'string' && options.handoffPath.trim().length > 0;
  if (hasBundle === hasHandoff) {
    throw makeError(WS32_ERROR_CODES.artifactRequired, 'Provide exactly one WS31 artifact: bundleDirectory or handoffPath');
  }
  const hasReviewPath = typeof options.reviewPath === 'string' && options.reviewPath.trim().length > 0;
  const hasReviewObject = options.review !== undefined;
  if (hasReviewPath === hasReviewObject) {
    throw makeError(WS32_ERROR_CODES.invalidOptions, 'Provide exactly one reviewPath or review object');
  }
  const hasDecisionPath = typeof options.decisionPath === 'string' && options.decisionPath.trim().length > 0;
  const hasDecisionObject = options.ownerDecision !== undefined;
  if (hasDecisionPath === hasDecisionObject) {
    throw makeError(WS32_ERROR_CODES.invalidOptions, 'Provide exactly one decisionPath or ownerDecision object');
  }
  if (typeof options.outputDirectory === 'string' && options.outputDirectory.trim().length > 0) {
    await assertNewWs32OutputDirectory(options.outputDirectory);
  }

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (...args) => {
    fetchCalls += 1;
    throw new Error('Network fetch is forbidden in WS32 decision recording: ' + String(args[0] ?? ''));
  };
  try {
    const review = hasReviewPath
      ? await readJsonFile(options.reviewPath, WS32_ERROR_CODES.invalidReview, 'WS32 review JSON')
      : options.review;
    const ownerDecision = hasDecisionPath
      ? await readJsonFile(options.decisionPath, WS32_ERROR_CODES.invalidOwnerDecision, 'WS32 owner decision JSON')
      : options.ownerDecision;

    const fresh = await reviewWs32Artifact({
      root: options.root,
      bundleDirectory: options.bundleDirectory,
      handoffPath: options.handoffPath,
      expectedCommit: options.expectedCommit
    });
    if (!fresh.ok) {
      throw makeError(WS32_ERROR_CODES.invalidReview,
        'The live WS32 review of the exact artifact is blocked; no decision can be recorded');
    }
    const reviewValidation = validateWs32Review(review, {
      expectedCommit: fresh.exactCommit,
      expectedHandoffDigest: fresh.artifact.handoffDigest,
      expectedReviewDigest: options.expectedReviewDigest,
      expectedMatrixSha256: fresh.artifact.releaseMatrix.sha256
    });
    if (!reviewValidation.ok) {
      throw makeError(mapValidationCode(reviewValidation, WS32_ERROR_CODES.invalidReview),
        'Supplied WS32 review is invalid or stale: ' + reviewValidation.formattedErrors.slice(0, 3).join('; '),
        reviewValidation);
    }
    if (options.expectedHandoffDigest &&
      fresh.artifact.handoffDigest !== options.expectedHandoffDigest) {
      throw makeError(WS32_ERROR_CODES.staleHandoffDigest,
        'Exact WS31 artifact digest does not match expectedHandoffDigest');
    }
    if (canonicalJson(review) !== canonicalJson(fresh)) {
      throw makeError(WS32_ERROR_CODES.staleOrSubstitutedReview,
        'Supplied WS32 review does not match the live review of the exact artifact');
    }
    const decisionValidation = validateWs32OwnerDecision(ownerDecision, {
      review: fresh,
      expectedCommit: fresh.exactCommit,
      expectedHandoffDigest: options.expectedHandoffDigest,
      expectedReviewDigest: options.expectedReviewDigest,
      expectedMatrixSha256: fresh.artifact.releaseMatrix.sha256
    });
    if (!decisionValidation.ok) {
      throw makeError(mapValidationCode(decisionValidation, WS32_ERROR_CODES.invalidOwnerDecision),
        'Owner decision is invalid: ' + decisionValidation.formattedErrors.slice(0, 3).join('; '),
        decisionValidation);
    }
    const record = buildWs32DecisionRecord({ review: fresh, ownerDecision });
    const recordValidation = validateWs32DecisionRecord(record, {
      review: fresh,
      expectedCommit: fresh.exactCommit,
      expectedHandoffDigest: options.expectedHandoffDigest,
      expectedReviewDigest: options.expectedReviewDigest,
      expectedMatrixSha256: fresh.artifact.releaseMatrix.sha256
    });
    if (!recordValidation.ok) {
      throw makeError(WS32_ERROR_CODES.invalidDecisionRecord,
        'Built WS32 decision record failed validation: ' + recordValidation.formattedErrors.slice(0, 3).join('; '),
        recordValidation);
    }
    if (fetchCalls !== 0) {
      throw makeError(WS32_ERROR_CODES.fetchForbidden, 'WS32 decision recording attempted a network fetch');
    }

    let output = null;
    if (typeof options.outputDirectory === 'string' && options.outputDirectory.trim().length > 0) {
      const root = await assertNewWs32OutputDirectory(options.outputDirectory);
      const reviewJson = jsonBytes(fresh);
      const reviewMarkdown = textBytes(renderWs32ReviewMarkdown(fresh));
      const recordJson = jsonBytes(record);
      const recordMarkdown = textBytes(renderWs32DecisionMarkdown(record));
      const files = [
        { path: 'review.json', bytes: reviewJson },
        { path: 'review.md', bytes: reviewMarkdown },
        { path: 'decision-record.json', bytes: recordJson },
        { path: 'decision-record.md', bytes: recordMarkdown }
      ];
      const manifestFiles = files.map(file => ({
        path: file.path,
        sha256: sha256Bytes(file.bytes),
        bytes: file.bytes.byteLength
      }));
      const manifest = {
        schema: 'launch-and-own/ws32-decision-bundle-manifest',
        version: 1,
        notice: WS32_NOTICE,
        exactCommit: record.exactCommit,
        handoffDigest: record.artifact.handoffDigest,
        reviewDigest: record.reviewDigest,
        recordDigest: record.recordDigest,
        decision: record.decision,
        approved: record.approved,
        releaseIssueRequested: record.releaseIssue.requestedByOwner === true,
        releaseIssueCreated: false,
        files: manifestFiles
      };
      const manifestBytes = jsonBytes(manifest);
      let created = false;
      const written = [];
      try {
        await mkdir(root);
        created = true;
        for (const file of files) {
          await writeFile(join(root, file.path), file.bytes, { flag: 'wx' });
          written.push({
            path: file.path,
            sha256: sha256Bytes(file.bytes),
            bytes: file.bytes.byteLength
          });
        }
        await writeFile(join(root, 'manifest.json'), manifestBytes, { flag: 'wx' });
        written.push({
          path: 'manifest.json',
          sha256: sha256Bytes(manifestBytes),
          bytes: manifestBytes.byteLength
        });
      } catch (error) {
        if (created) await rm(root, { recursive: true, force: true }).catch(() => {});
        if (error && typeof error.code === 'string' && error.code.startsWith('ws32_')) throw error;
        throw makeError(WS32_ERROR_CODES.outputWriteFailed, 'Could not write the WS32 decision bundle');
      }
      output = {
        schema: WS32_RECORD_WRITE_SCHEMA,
        version: WS32_RECORD_WRITE_VERSION,
        kind: 'decision-bundle',
        ok: true,
        directory: root,
        exactCommit: record.exactCommit,
        handoffDigest: record.artifact.handoffDigest,
        reviewDigest: record.reviewDigest,
        recordDigest: record.recordDigest,
        decision: record.decision,
        approved: record.approved,
        releaseIssueRequested: record.releaseIssue.requestedByOwner === true,
        releaseIssueCreated: false,
        files: written,
        manifest
      };
    }
    return {
      schema: WS32_RECORD_WRITE_SCHEMA,
      version: WS32_RECORD_WRITE_VERSION,
      kind: output?.kind ?? 'record-only',
      ok: true,
      record,
      output
    };
  } finally {
    globalThis.fetch = originalFetch;
  }
}
