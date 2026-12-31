// WS32 Node-only owner review runner (M6 hub #313, work thread #421).
//
// Loads an exact WS31 bundle directory or handoff JSON, verifies it with the
// live WS31 verifier/validator and the clean exact Git commit, recomputes the
// live release-matrix pin, and builds the pure WS32 owner review packet over
// original designs, customer ownership and rollback. No network, provider,
// publication, deployment, spend or release-matrix write exists here.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeWs31HandoffDigest, validateWs31Handoff } from '../ws31-write/handoff.js';
import { verifyWs31Bundle } from '../ws31-write/verify.js';
import { WS32_ERROR_CODES, WS32_RELEASE_MATRIX_PATH } from './contract.js';
import { buildWs32Review } from './gate.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

const sha256Bytes = bytes => createHash('sha256').update(bytes).digest('hex');

function makeError(code, message, detail = null) {
  const error = new Error(message);
  error.code = code;
  if (detail !== null) error.detail = detail;
  return error;
}

export function readWs32GitCommit(root) {
  let sha;
  try {
    sha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  } catch {
    throw makeError(WS32_ERROR_CODES.gitCommitUnavailable, 'Could not resolve the exact Git HEAD commit');
  }
  if (!/^[a-f0-9]{40}$/.test(sha)) {
    throw makeError(WS32_ERROR_CODES.gitCommitUnavailable, 'Git HEAD did not resolve to a 40-character commit SHA');
  }
  const committedAt = execFileSync('git', ['show', '-s', '--format=%cI', sha], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
  const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim() || 'HEAD';
  const status = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return {
    exactCommit: sha,
    commit: {
      sha,
      short: sha.slice(0, 7),
      committedAt: committedAt.slice(0, 80),
      branch: branch.slice(0, 200),
      worktreeClean: status.trim().length === 0
    }
  };
}

function readCleanGitCommit(root) {
  const result = readWs32GitCommit(root);
  const generator = root === ROOT ? result : readWs32GitCommit(ROOT);
  if (!result.commit.worktreeClean || !generator.commit.worktreeClean ||
    generator.exactCommit !== result.exactCommit) {
    throw makeError(WS32_ERROR_CODES.dirtyWorktree,
      'WS32 requires a clean checkout at the exact reviewed commit; commit or remove local changes first');
  }
  return result;
}

function readLiveReleaseMatrix(root) {
  let bytes;
  try {
    bytes = readFileSync(join(root, WS32_RELEASE_MATRIX_PATH));
  } catch {
    throw makeError(WS32_ERROR_CODES.artifactInvalid, 'Could not read the live release matrix');
  }
  return { sha256: sha256Bytes(bytes), bytes: bytes.byteLength };
}

async function verifyBundleArtifact(bundleDirectory, root, expectedCommit) {
  const verification = await verifyWs31Bundle({
    directory: bundleDirectory,
    root,
    expectedCommit
  });
  if (!verification.ok) {
    throw makeError(WS32_ERROR_CODES.bundleInvalid,
      'WS31 bundle verification failed: ' + (verification.formattedErrors ?? []).slice(0, 3).join('; '),
      verification);
  }
  let handoff;
  try {
    handoff = JSON.parse(await readFile(join(resolve(bundleDirectory), 'handoff.json'), 'utf8'));
  } catch {
    throw makeError(WS32_ERROR_CODES.bundleFileMissing, 'Could not read handoff.json from the WS31 bundle');
  }
  // This is a second read of the file: only the exact content WS31 verified may be reviewed.
  if (handoff?.handoffDigest !== verification.handoffDigest ||
    computeWs31HandoffDigest(handoff) !== verification.handoffDigest) {
    throw makeError(WS32_ERROR_CODES.bundleInvalid, 'WS31 handoff.json changed after bundle verification');
  }
  return {
    handoff,
    artifactVerification: {
      mode: 'bundle',
      ok: verification.ok === true,
      bundleVerified: verification.bundleVerified === true,
      manifestVerified: verification.manifestVerified === true,
      filesChecked: Number.isInteger(verification.filesChecked) ? verification.filesChecked : 0,
      complete: verification.ok === true &&
        verification.bundleVerified === true &&
        verification.manifestVerified === true &&
        verification.filesChecked > 0
    }
  };
}

async function verifyHandoffArtifact(handoffPath, expectedCommit, liveReleaseMatrix) {
  let handoff;
  try {
    handoff = JSON.parse(await readFile(resolve(handoffPath), 'utf8'));
  } catch {
    throw makeError(WS32_ERROR_CODES.artifactInvalid, 'Could not read the WS31 handoff JSON file');
  }
  const validation = validateWs31Handoff(handoff, {
    expectedCommit,
    expectedMatrixSha256: liveReleaseMatrix.sha256
  });
  if (!validation.ok) {
    throw makeError(WS32_ERROR_CODES.artifactInvalid,
      'WS31 handoff validation failed: ' + (validation.formattedErrors ?? []).slice(0, 3).join('; '),
      validation);
  }
  return {
    handoff,
    artifactVerification: {
      mode: 'handoff',
      ok: true,
      bundleVerified: false,
      manifestVerified: false,
      filesChecked: 0,
      complete: true
    }
  };
}

export async function reviewWs32Artifact(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw makeError(WS32_ERROR_CODES.invalidOptions, 'reviewWs32Artifact options must be an object');
  }
  const allowed = new Set([
    'root',
    'bundleDirectory',
    'handoffPath',
    'expectedCommit'
  ]);
  for (const key of Object.keys(options)) {
    if (!allowed.has(key)) throw makeError(WS32_ERROR_CODES.unknownOption, 'Unknown reviewWs32Artifact option');
  }
  const hasBundle = typeof options.bundleDirectory === 'string' && options.bundleDirectory.trim().length > 0;
  const hasHandoff = typeof options.handoffPath === 'string' && options.handoffPath.trim().length > 0;
  if (hasBundle === hasHandoff) {
    throw makeError(WS32_ERROR_CODES.artifactRequired, 'Provide exactly one WS31 artifact: bundleDirectory or handoffPath');
  }
  const root = options.root ? resolve(options.root) : ROOT;
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (...args) => {
    fetchCalls += 1;
    throw new Error('Network fetch is forbidden in WS32 owner acceptance gate: ' + String(args[0] ?? ''));
  };
  try {
    const head = readCleanGitCommit(root);
    if (typeof options.expectedCommit === 'string' && options.expectedCommit.length > 0) {
      if (!/^[a-f0-9]{40}$/.test(options.expectedCommit)) {
        throw makeError(WS32_ERROR_CODES.invalidOptions, 'expectedCommit must be a 40-character lowercase commit SHA');
      }
      if (options.expectedCommit !== head.exactCommit) {
        throw makeError(WS32_ERROR_CODES.staleCommit, 'Expected commit does not match the clean checkout HEAD');
      }
    }
    const liveReleaseMatrix = readLiveReleaseMatrix(root);
    const artifact = hasBundle
      ? await verifyBundleArtifact(options.bundleDirectory, root, head.exactCommit)
      : await verifyHandoffArtifact(options.handoffPath, head.exactCommit, liveReleaseMatrix);
    if (artifact.handoff.exactCommit !== head.exactCommit) {
      throw makeError(WS32_ERROR_CODES.staleCommit, 'WS31 artifact exact commit does not match the clean checkout HEAD');
    }
    const review = buildWs32Review({
      handoff: artifact.handoff,
      artifactVerification: artifact.artifactVerification,
      liveReleaseMatrix
    });
    if (fetchCalls !== 0) {
      throw makeError(WS32_ERROR_CODES.fetchForbidden, 'WS32 review attempted a network fetch');
    }
    return review;
  } finally {
    globalThis.fetch = originalFetch;
  }
}
