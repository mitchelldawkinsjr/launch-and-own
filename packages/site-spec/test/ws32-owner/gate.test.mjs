// WS32 live owner acceptance gate tests over a real WS31 review bundle
// (M6 hub #313, work thread #421).
//
// Generates one real WS31 bundle in a committed throwaway snapshot, then tests
// the pure validators, the real review/record/verify Node entry points and the
// CLI for approvals, change requests, rejections, stale/tampered evidence,
// callback refusals, owner-requested release issue drafts and zero side effects.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import fsPromises, { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { cleanSnapshot } from './snapshot.mjs';

const ROOT = cleanSnapshot();
const SRC = resolve(ROOT, 'packages/site-spec/src/ws32-owner');
const load = name => import(pathToFileURL(join(SRC, name)));
const ws32 = await load('index.js');
const contract = await load('contract.js');
const { reviewWs32Artifact } = await load('runner.js');
const { recordWs32Decision, writeWs32ReviewPacket } = await load('recorder.js');
const { verifyWs32DecisionBundle } = await load('verify.js');
const {
  buildOriginalDesignFacts,
  computeOriginalDesignDigest,
  buildWs32DecisionRecord,
  computeWs32DecisionRecordDigest,
  validateWs32Review,
  validateWs32OwnerDecision,
  validateWs32DecisionRecord,
  renderWs32ReviewMarkdown,
  renderWs32DecisionMarkdown
} = ws32;
const {
  WS32_DECISION_NOTICE,
  WS32_DECISION_RECORD_SCHEMA,
  WS32_DECISION_SCOPE,
  WS32_EFFECTS_POLICY,
  WS32_OWNER_DECISION_SCHEMA,
  WS32_OWNER_DECISION_VERSION,
  WS32_RELEASE_MATRIX_PATH,
  WS32_RELEASE_ISSUE_SCHEMA,
  WS32_REVIEW_SCHEMA,
  WS32_VALIDATION_SCHEMA
} = contract;

const CLI = resolve(SRC, 'cli.js');
const WS31_CLI = resolve(ROOT, 'packages/site-spec/src/ws31-write/cli.js');
const MATRIX_PATH = join(ROOT, WS32_RELEASE_MATRIX_PATH);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const HEAD = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

function cleanEnv() {
  const env = { PATH: process.env.PATH ?? '', NODE_NO_WARNINGS: '1' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

function runCli(args, timeout = 120000) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    env: cleanEnv(),
    encoding: 'utf8',
    timeout
  });
}

async function withTemp(t, prefix = 'ws32-test-') {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function ownerDecision(review, overrides = {}) {
  return {
    schema: WS32_OWNER_DECISION_SCHEMA,
    version: WS32_OWNER_DECISION_VERSION,
    notice: WS32_DECISION_NOTICE,
    scope: WS32_DECISION_SCOPE,
    reviewer: 'Synthetic Test Owner',
    role: 'Repository owner (test fixture)',
    decision: 'approved',
    recordedAt: '2026-12-31',
    exactCommit: review.exactCommit,
    handoffDigest: review.artifact.handoffDigest,
    reviewDigest: review.reviewDigest,
    requestSeparateReleaseIssue: false,
    notes: 'Test-only synthetic owner decision fixture; not a real owner decision.',
    ...overrides
  };
}

let bundlePromise = null;
function getBundleDir() {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const base = mkdtempSync(join(tmpdir(), 'ws32-bundle-'));
      process.on('exit', () => rmSync(base, { recursive: true, force: true }));
      const dir = join(base, 'ws31-bundle');
      const result = spawnSync(process.execPath, [WS31_CLI, 'run', '--out', dir], {
        cwd: ROOT,
        env: cleanEnv(),
        encoding: 'utf8',
        timeout: 240000
      });
      assert.equal(result.status, 0, 'WS31 bundle generation failed: ' + (result.stdout || result.stderr).slice(0, 800));
      return dir;
    })();
  }
  return bundlePromise;
}

let reviewPromise = null;
function getReview() {
  if (!reviewPromise) {
    reviewPromise = (async () => {
      const bundleDir = await getBundleDir();
      return reviewWs32Artifact({ root: ROOT, bundleDirectory: bundleDir });
    })();
  }
  return reviewPromise;
}

test('WS32 reviews the exact live WS31 bundle: artifact, original designs, ownership and rollback', async () => {
  const review = await getReview();
  assert.equal(review.schema, WS32_REVIEW_SCHEMA);
  assert.equal(review.version, 1);
  assert.equal(review.status, 'pending-owner-decision');
  assert.equal(review.ok, true);
  assert.equal(review.selfApproved, false);
  assert.equal(review.ownerDecisionRequired, true);
  assert.equal(review.ownerDecisionRecorded, false);
  assert.equal(review.productionReady, false);
  assert.equal(review.productionWired, false);
  assert.equal(review.deployment, false);
  assert.equal(review.publication, false);
  assert.equal(review.providerCalls, false);
  assert.equal(review.spend, false);
  assert.equal(review.oauthScopeChanges, false);
  assert.equal(review.releaseMatrixChanged, false);
  assert.equal(review.autoPromoted, false);
  assert.equal(review.exactCommit, HEAD);
  assert.equal(review.commit.sha, HEAD);
  assert.equal(review.commit.worktreeClean, true);
  assert.match(review.reviewDigest, /^[a-f0-9]{64}$/);
  assert.equal(review.reviewDigest, ws32.computeWs32ReviewDigest(review));

  assert.equal(review.artifact.source, 'WS31 owner review handoff');
  assert.equal(review.artifact.handoffSchema, 'launch-and-own/ws31-owner-review-handoff');
  assert.equal(review.artifact.handoffVersion, 1);
  assert.equal(review.artifact.handoffStatus, 'ready-for-owner-review');
  assert.equal(review.artifact.exactCommit, HEAD);
  assert.match(review.artifact.handoffDigest, /^[a-f0-9]{64}$/);
  assert.match(review.artifact.registryDigest, /^[a-f0-9]{64}$/);
  assert.equal(review.artifact.releaseMatrix.path, WS32_RELEASE_MATRIX_PATH);
  assert.equal(review.artifact.releaseMatrix.sha256, sha256(readFileSync(MATRIX_PATH)));
  assert.equal(review.artifact.releaseMatrix.changed, false);
  assert.equal(review.artifact.artifactOwnerAcceptanceRecorded, false);
  assert.equal(review.artifact.artifactApprovalRecorded, false);
  assert.equal(review.artifactVerification.mode, 'bundle');
  assert.equal(review.artifactVerification.ok, true);
  assert.equal(review.artifactVerification.complete, true);
  assert.equal(review.artifactVerification.bundleVerified, true);
  assert.equal(review.artifactVerification.manifestVerified, true);
  assert.ok(review.artifactVerification.filesChecked > 50);

  const design = review.reviewSections.originalDesigns;
  assert.equal(design.schema, 'launch-and-own/ws32-original-design-review');
  assert.equal(design.ok, true);
  assert.equal(design.originalDesignDigest, computeOriginalDesignDigest(buildOriginalDesignFacts()));
  assert.deepEqual(design.originalDesigns.presetIds, ['fieldnote', 'signal']);
  assert.equal(design.originalDesigns.tokenCount, 63);
  assert.equal(design.originalDesigns.designSystemVersion, 1);
  assert.equal(design.originalDesigns.appearanceDirectionStatus, 'final-original-appearance-direction-for-M3');
  assert.deepEqual(design.checks.map(entry => entry.id), [...contract.WS32_DESIGN_CHECK_IDS]);
  assert.ok(design.checks.every(entry => entry.ok === true));
  assert.equal(design.summary.passed, 4);

  const ownership = review.reviewSections.customerOwnership;
  assert.equal(ownership.schema, 'launch-and-own/ws32-customer-ownership-review');
  assert.equal(ownership.ok, true);
  assert.equal(ownership.customerOwnershipConfirmed, true);
  assert.equal(ownership.ownership.customerOwnsSource, true);
  assert.equal(ownership.ownership.customerOwnsStaticOutput, true);
  assert.equal(ownership.ownership.customerControlsSiteSpec, true);
  assert.equal(ownership.ownership.centralRuntimeDependency, false);
  assert.equal(ownership.ownership.providerCredentialsRequired, false);
  assert.equal(ownership.ownership.sourceArchiveSha256, review.artifact.sourceArchiveSha256);
  assert.equal(ownership.ownership.staticArchiveSha256, review.artifact.staticArchiveSha256);
  assert.match(ownership.ownershipDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(ownership.checks.map(entry => entry.id), [...contract.WS32_OWNERSHIP_CHECK_IDS]);
  assert.ok(ownership.checks.every(entry => entry.ok === true));

  const rollback = review.reviewSections.rollback;
  assert.equal(rollback.schema, 'launch-and-own/ws32-rollback-review');
  assert.equal(rollback.ok, true);
  assert.equal(rollback.rollbackConfirmed, true);
  assert.equal(rollback.ws32Rollback.productionRollbackRequired, false);
  assert.equal(rollback.ws32Rollback.dataRollbackRequired, false);
  assert.equal(rollback.ws32Rollback.providerCleanupRequired, false);
  assert.equal(rollback.ws32Rollback.releaseMatrixTouched, false);
  assert.equal(rollback.ws32Rollback.autoPromotionRequired, false);
  assert.equal(rollback.liveReleaseMatrix.sha256, sha256(readFileSync(MATRIX_PATH)));
  assert.deepEqual(rollback.checks.map(entry => entry.id), [...contract.WS32_ROLLBACK_CHECK_IDS]);
  assert.ok(rollback.checks.every(entry => entry.ok === true));
  assert.match(rollback.rollbackDigest, /^[a-f0-9]{64}$/);

  assert.deepEqual(review.effects, WS32_EFFECTS_POLICY);
  assert.ok(Object.values(review.effects).every(value => value === false));
  assert.deepEqual(review.decisionContract, contract.WS32_OWNER_DECISION_CONTRACT);
  assert.deepEqual(review.releaseIssuePolicy, contract.WS32_RELEASE_ISSUE_POLICY);

  const validation = validateWs32Review(review, {
    expectedCommit: HEAD,
    expectedHandoffDigest: review.artifact.handoffDigest,
    expectedReviewDigest: review.reviewDigest,
    expectedMatrixSha256: sha256(readFileSync(MATRIX_PATH))
  });
  assert.equal(validation.schema, WS32_VALIDATION_SCHEMA);
  assert.equal(validation.ok, true, validation.formattedErrors.join('\n'));
  assert.equal(validation.status, 'review-verified');
  assert.equal(validation.ownerDecisionRecorded, false);
  assert.equal(validation.productionReady, false);
  assert.ok(Object.values(validation.effects).every(value => value === false));
  assert.match(renderWs32ReviewMarkdown(review), /## Owner decision required/);
  assert.match(renderWs32ReviewMarkdown(review), /Original designs/);
  assert.match(renderWs32ReviewMarkdown(review), /Customer ownership/);
  assert.match(renderWs32ReviewMarkdown(review), /Rollback/);

  // The runner's fetch guard refuses network and performs zero fetch calls.
  const bundleDir = await getBundleDir();
  const originalFetch = globalThis.fetch;
  let observedFetch = 0;
  globalThis.fetch = () => {
    observedFetch += 1;
    throw new Error('outer fetch must not be called');
  };
  try {
    const again = await reviewWs32Artifact({ root: ROOT, bundleDirectory: bundleDir });
    assert.equal(again.reviewDigest, review.reviewDigest);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(observedFetch, 0);
});

test('WS32 handoff-only mode reviews the exact handoff JSON without claiming bundle verification', async () => {
  const bundleDir = await getBundleDir();
  const review = await getReview();
  const handoffReview = await reviewWs32Artifact({
    root: ROOT,
    handoffPath: join(bundleDir, 'handoff.json')
  });
  assert.equal(handoffReview.ok, true);
  assert.equal(handoffReview.artifactVerification.mode, 'handoff');
  assert.equal(handoffReview.artifactVerification.ok, true);
  assert.equal(handoffReview.artifactVerification.complete, true);
  assert.equal(handoffReview.artifactVerification.bundleVerified, false);
  assert.equal(handoffReview.artifactVerification.manifestVerified, false);
  assert.equal(handoffReview.artifactVerification.filesChecked, 0);
  assert.equal(handoffReview.artifact.handoffDigest, review.artifact.handoffDigest);
  assert.equal(handoffReview.exactCommit, review.exactCommit);
  assert.notEqual(handoffReview.reviewDigest, review.reviewDigest);
  assert.deepEqual(handoffReview.reviewSections, review.reviewSections);
  assert.equal(validateWs32Review(handoffReview, { expectedCommit: HEAD }).ok, true);
});

test('WS32 refuses stale, tampered and substituted WS31 artifacts through the real entry point', async (t) => {
  const bundleDir = await getBundleDir();
  const temp = await withTemp(t);

  const tamperedBundle = join(temp, 'tampered-bundle');
  cpSync(bundleDir, tamperedBundle, { recursive: true });
  const previewPath = join(tamperedBundle, 'examples', 'preview', 'index.html');
  await writeFile(previewPath, Buffer.concat([await readFile(previewPath), Buffer.from('<!-- tampered -->')]));
  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT, bundleDirectory: tamperedBundle }),
    error => error.code === 'bundle_invalid'
  );

  const handoff = JSON.parse(await readFile(join(bundleDir, 'handoff.json'), 'utf8'));
  const tamperedHandoff = clone(handoff);
  tamperedHandoff.previewExample.previewDigest = 'f'.repeat(64);
  const tamperedHandoffPath = join(temp, 'tampered-handoff.json');
  await writeFile(tamperedHandoffPath, JSON.stringify(tamperedHandoff, null, 2));
  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT, handoffPath: tamperedHandoffPath }),
    error => error.code === 'artifact_invalid'
  );

  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT, bundleDirectory: bundleDir, expectedCommit: '0'.repeat(40) }),
    error => error.code === 'stale_commit'
  );
  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT }),
    error => error.code === 'artifact_required'
  );
  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT, bundleDirectory: bundleDir, handoffPath: tamperedHandoffPath }),
    error => error.code === 'artifact_required'
  );

  const review = await getReview();
  const staleMatrix = validateWs32Review(review, { expectedMatrixSha256: 'f'.repeat(64) });
  assert.equal(staleMatrix.ok, false);
  assert.match(staleMatrix.formattedErrors.join('\n'), /stale_matrix_digest/);
  const staleCommit = validateWs32Review(review, { expectedCommit: '0'.repeat(40) });
  assert.equal(staleCommit.ok, false);
  assert.match(staleCommit.formattedErrors.join('\n'), /stale_commit/);
  const staleHandoff = validateWs32Review(review, { expectedHandoffDigest: 'f'.repeat(64) });
  assert.equal(staleHandoff.ok, false);
  assert.match(staleHandoff.formattedErrors.join('\n'), /stale_handoff_digest/);
  const staleReview = validateWs32Review(review, { expectedReviewDigest: 'f'.repeat(64) });
  assert.equal(staleReview.ok, false);
  assert.match(staleReview.formattedErrors.join('\n'), /stale_review_digest/);
});

test('WS32 refuses a valid handoff swapped in after WS31 bundle verification, for review and record', async (t) => {
  const { computeWs31HandoffDigest, validateWs31Handoff } =
    await import(pathToFileURL(join(ROOT, 'packages/site-spec/src/ws31-write/handoff.js')));
  const temp = await withTemp(t);
  const bundleDir = join(temp, 'raced-bundle');
  cpSync(await getBundleDir(), bundleDir, { recursive: true });
  const handoffPath = join(bundleDir, 'handoff.json');
  const original = await readFile(handoffPath, 'utf8');
  const substituted = JSON.parse(original);
  substituted.commit.branch = 'substituted-branch';
  substituted.handoffDigest = computeWs31HandoffDigest(substituted);
  assert.equal(validateWs31Handoff(substituted, { expectedCommit: HEAD }).ok, true);
  const matrix = readFileSync(MATRIX_PATH);
  // The review an unchecked second read would produce, so record has a matching one to accept.
  const forged = ws32.buildWs32Review({
    handoff: substituted,
    artifactVerification: (await getReview()).artifactVerification,
    liveReleaseMatrix: { sha256: sha256(matrix), bytes: matrix.byteLength }
  });

  const realReadFile = fsPromises.readFile;
  const VERIFIER_READS = 2; // handoff parse, then its manifest hash check
  let reads = 0;
  let swaps = 0;
  t.mock.method(fsPromises, 'readFile', async (path, ...rest) => {
    const content = await realReadFile(path, ...rest);
    if (path === handoffPath && ++reads === VERIFIER_READS) {
      swaps += 1;
      writeFileSync(handoffPath, JSON.stringify(substituted));
    }
    return content;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });

  // Matching the message proves the verifier passed and the second-read check refused.
  const refusedAfterVerification = { code: 'bundle_invalid', message: /changed after bundle verification/ };
  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT, bundleDirectory: bundleDir }),
    refusedAfterVerification
  );
  assert.equal(swaps, 1);

  writeFileSync(handoffPath, original);
  reads = 0;
  swaps = 0;
  const outputDirectory = join(temp, 'raced-decision');
  await assert.rejects(
    () => recordWs32Decision({
      root: ROOT, bundleDirectory: bundleDir, review: forged,
      ownerDecision: ownerDecision(forged), outputDirectory
    }),
    refusedAfterVerification
  );
  assert.equal(swaps, 1);
  assert.equal(existsSync(outputDirectory), false);
});

test('WS32 review validator refuses tampered sections, callbacks and stale digests', async () => {
  const review = await getReview();
  const reDigest = copy => {
    copy.reviewDigest = ws32.computeWs32ReviewDigest(copy);
    return copy;
  };

  const badStatus = clone(review);
  badStatus.status = 'approved';
  assert.match(validateWs32Review(reDigest(badStatus)).formattedErrors.join('\n'), /invalid_review_status/);

  const extra = clone(review);
  extra.unexpected = true;
  assert.match(validateWs32Review(reDigest(extra)).formattedErrors.join('\n'), /unknown_review_field/);

  const missing = clone(review);
  delete missing.reviewDigest;
  assert.match(validateWs32Review(missing).formattedErrors.join('\n'), /missing_review_field|invalid_review_digest/);

  const designTamper = clone(review);
  designTamper.reviewSections.originalDesigns.originalDesignDigest = 'f'.repeat(64);
  assert.match(validateWs32Review(reDigest(designTamper)).formattedErrors.join('\n'), /stale_original_design_digest/);

  const ownershipTamper = clone(review);
  ownershipTamper.reviewSections.customerOwnership.ownership.customerOwnsSource = false;
  assert.match(validateWs32Review(reDigest(ownershipTamper)).formattedErrors.join('\n'), /invalid_ownership_confirmation/);

  const ownershipDigestTamper = clone(review);
  ownershipDigestTamper.reviewSections.customerOwnership.ownershipDigest = 'f'.repeat(64);
  assert.match(validateWs32Review(reDigest(ownershipDigestTamper)).formattedErrors.join('\n'), /ownership_digest_mismatch/);

  const rollbackTamper = clone(review);
  rollbackTamper.reviewSections.rollback.rollbackDigest = 'f'.repeat(64);
  assert.match(validateWs32Review(reDigest(rollbackTamper)).formattedErrors.join('\n'), /rollback_digest_mismatch/);

  const rollbackBoundary = clone(review);
  rollbackBoundary.reviewSections.rollback.ws32Rollback.productionRollbackRequired = true;
  assert.match(validateWs32Review(reDigest(rollbackBoundary)).formattedErrors.join('\n'), /invalid_ws32_rollback/);

  const flagsTamper = clone(review);
  flagsTamper.autoPromoted = true;
  assert.match(validateWs32Review(reDigest(flagsTamper)).formattedErrors.join('\n'), /review_effect_claim/);

  const digestTamper = clone(review);
  digestTamper.reviewDigest = 'f'.repeat(64);
  assert.match(validateWs32Review(digestTamper).formattedErrors.join('\n'), /stale_or_substituted_review_digest/);

  let invoked = 0;
  const callbackReview = clone(review);
  Object.defineProperty(callbackReview, 'reviewDigest', {
    enumerable: true,
    get() {
      invoked += 1;
      return review.reviewDigest;
    }
  });
  const callbackResult = validateWs32Review(callbackReview);
  assert.equal(callbackResult.ok, false);
  assert.match(callbackResult.formattedErrors.join('\n'), /callback_not_allowed/);
  assert.equal(invoked, 0);
});

test('WS32 validates separate owner decisions for approved, changes-requested and rejected without side effects', async () => {
  const review = await getReview();
  for (const decision of ['approved', 'changes-requested', 'rejected']) {
    const record = ownerDecision(review, { decision });
    const result = validateWs32OwnerDecision(record, {
      review,
      expectedCommit: HEAD,
      expectedHandoffDigest: review.artifact.handoffDigest,
      expectedReviewDigest: review.reviewDigest
    });
    assert.equal(result.ok, true, decision + ': ' + result.formattedErrors.join('\n'));
    assert.equal(result.decision, decision);
    assert.equal(result.approved, decision === 'approved');
    assert.equal(result.status, decision === 'approved' ? 'owner-approved-offline-only' : 'owner-recorded-' + decision);
    assert.equal(result.ownerDecisionRecorded, true);
    assert.equal(result.releaseIssueCreated, false);
    assert.equal(result.promotionAllowedByThisRecord, false);
    assert.ok(Object.values(result.effects).every(value => value === false));
  }

  const base = ownerDecision(review);
  const cases = [
    [{ decision: 'pending' }, /invalid_decision/],
    [{ exactCommit: '0'.repeat(40) }, /commit_mismatch/],
    [{ handoffDigest: 'f'.repeat(64) }, /handoff_digest_mismatch/],
    [{ reviewDigest: 'f'.repeat(64) }, /review_digest_mismatch/],
    [{ reviewer: '' }, /invalid_decision_text|minChars|missing|required/i],
    [{ recordedAt: '2026-02-30' }, /invalid_decision_date/],
    [{ requestSeparateReleaseIssue: 'yes' }, /invalid_release_issue_request/],
    [{ requestSeparateReleaseIssue: true, decision: 'changes-requested' }, /release_issue_requires_approved_decision/],
    [{ requestSeparateReleaseIssue: true, decision: 'rejected' }, /release_issue_requires_approved_decision/],
    [{ notes: 'leaked ghp_abcdefghijklmnopqrstuvwxyz0123456789' }, /secret|token|credential/i],
    [{ extra: true }, /unknown_decision_field/]
  ];
  for (const [override, pattern] of cases) {
    const result = validateWs32OwnerDecision({ ...base, ...override }, { review });
    assert.equal(result.ok, false, JSON.stringify(override));
    assert.match(result.formattedErrors.join('\n'), pattern, JSON.stringify(override));
  }
  const missing = clone(base);
  delete missing.notes;
  assert.match(validateWs32OwnerDecision(missing, { review }).formattedErrors.join('\n'), /missing_decision_field/);

  const stale = validateWs32OwnerDecision(base, {
    review,
    expectedCommit: '0'.repeat(40),
    expectedReviewDigest: 'f'.repeat(64)
  });
  assert.equal(stale.ok, false);
  assert.match(stale.formattedErrors.join('\n'), /stale_commit/);
  assert.match(stale.formattedErrors.join('\n'), /stale_review_digest/);

  let invoked = 0;
  const callbackDecision = { ...base };
  Object.defineProperty(callbackDecision, 'notes', {
    enumerable: true,
    get() {
      invoked += 1;
      return 'never read';
    }
  });
  const callbackResult = validateWs32OwnerDecision(callbackDecision, { review });
  assert.equal(callbackResult.ok, false);
  assert.match(callbackResult.formattedErrors.join('\n'), /callback_not_allowed/);
  assert.equal(invoked, 0);
});

test('WS32 decision record drafts a separate release issue only on explicit approved owner request', async () => {
  const review = await getReview();
  const approved = buildWs32DecisionRecord({
    review,
    ownerDecision: ownerDecision(review)
  });
  assert.equal(approved.schema, WS32_DECISION_RECORD_SCHEMA);
  assert.equal(approved.status, 'owner-decision-recorded');
  assert.equal(approved.approved, true);
  assert.equal(approved.ownerDecisionRecorded, true);
  assert.equal(approved.selfApproved, false);
  assert.equal(approved.approvedDoesNotAutoPromote, true);
  assert.equal(approved.releaseIssue.requestedByOwner, false);
  assert.equal(approved.releaseIssue.created, false);
  assert.equal(approved.releaseIssue.draft, null);
  assert.match(approved.recordDigest, /^[a-f0-9]{64}$/);
  assert.equal(approved.recordDigest, computeWs32DecisionRecordDigest(approved));
  assert.ok(Object.values(approved.effects).every(value => value === false));
  const approvedValidation = validateWs32DecisionRecord(approved, { review });
  assert.equal(approvedValidation.ok, true, approvedValidation.formattedErrors.join('\n'));
  assert.equal(approvedValidation.approved, true);
  assert.equal(approvedValidation.releaseIssueRequested, false);
  assert.equal(approvedValidation.releaseIssueCreated, false);
  assert.match(renderWs32DecisionMarkdown(approved), /No separate release issue was requested/);

  for (const decision of ['changes-requested', 'rejected']) {
    const record = buildWs32DecisionRecord({
      review,
      ownerDecision: ownerDecision(review, { decision })
    });
    assert.equal(record.approved, false);
    assert.equal(record.decision, decision);
    assert.equal(record.releaseIssue.requestedByOwner, false);
    assert.equal(record.releaseIssue.draft, null);
    assert.equal(validateWs32DecisionRecord(record, { review }).ok, true);
    assert.match(renderWs32DecisionMarkdown(record), /No separate release issue was requested/);
  }

  const requested = buildWs32DecisionRecord({
    review,
    ownerDecision: ownerDecision(review, { requestSeparateReleaseIssue: true })
  });
  assert.equal(requested.approved, true);
  assert.equal(requested.releaseIssue.requestedByOwner, true);
  assert.equal(requested.releaseIssue.created, false);
  const draft = requested.releaseIssue.draft;
  assert.equal(draft.schema, WS32_RELEASE_ISSUE_SCHEMA);
  assert.equal(draft.status, 'requested-by-owner-not-created');
  assert.equal(draft.requestedByOwner, true);
  assert.equal(draft.created, false);
  assert.equal(draft.autoCreated, false);
  assert.equal(draft.providerCalls, false);
  assert.equal(draft.requiresManualOwnerFiling, true);
  assert.equal(draft.releaseMatrixChange, false);
  assert.equal(draft.exactCommit, HEAD);
  assert.equal(draft.handoffDigest, review.artifact.handoffDigest);
  assert.equal(draft.reviewDigest, review.reviewDigest);
  assert.match(draft.title, new RegExp(HEAD.slice(0, 7)));
  assert.match(draft.body, /did not create this issue/);
  assert.match(draft.body, new RegExp(review.artifact.handoffDigest));
  assert.equal(validateWs32DecisionRecord(requested, { review }).ok, true);
  assert.match(renderWs32DecisionMarkdown(requested), /has \*\*not\*\* been created/);

  const tamperedDraft = clone(requested);
  tamperedDraft.releaseIssue.draft.created = true;
  tamperedDraft.releaseIssue.draft.autoCreated = true;
  tamperedDraft.recordDigest = computeWs32DecisionRecordDigest(tamperedDraft);
  const tamperedDraftResult = validateWs32DecisionRecord(tamperedDraft, { review });
  assert.equal(tamperedDraftResult.ok, false);
  assert.match(tamperedDraftResult.formattedErrors.join('\n'), /release_issue_draft_mismatch/);

  const unrequestedDraft = clone(approved);
  unrequestedDraft.releaseIssue.draft = clone(draft);
  unrequestedDraft.recordDigest = computeWs32DecisionRecordDigest(unrequestedDraft);
  const unrequestedResult = validateWs32DecisionRecord(unrequestedDraft, { review });
  assert.equal(unrequestedResult.ok, false);
  assert.match(unrequestedResult.formattedErrors.join('\n'), /release_issue_unrequested_draft/);

  const tamperedRecord = clone(approved);
  tamperedRecord.approved = false;
  tamperedRecord.recordDigest = computeWs32DecisionRecordDigest(tamperedRecord);
  assert.equal(validateWs32DecisionRecord(tamperedRecord, { review }).ok, false);

  const callbackRecord = clone(approved);
  let invoked = 0;
  Object.defineProperty(callbackRecord, 'recordDigest', {
    enumerable: true,
    get() {
      invoked += 1;
      return approved.recordDigest;
    }
  });
  const callbackResult = validateWs32DecisionRecord(callbackRecord, { review });
  assert.equal(callbackResult.ok, false);
  assert.match(callbackResult.formattedErrors.join('\n'), /callback_not_allowed/);
  assert.equal(invoked, 0);
});

test('WS32 records decisions in memory and in brand-new directories and verifies exact bundles', async (t) => {
  const bundleDir = await getBundleDir();
  const review = await getReview();
  const temp = await withTemp(t);
  const reviewPath = join(temp, 'review.json');
  await writeFile(reviewPath, JSON.stringify(review, null, 2) + '\n');
  const decisionPath = join(temp, 'decision.json');
  await writeFile(decisionPath, JSON.stringify(ownerDecision(review), null, 2) + '\n');

  const inMemory = await recordWs32Decision({
    root: ROOT,
    bundleDirectory: bundleDir,
    reviewPath,
    decisionPath
  });
  assert.equal(inMemory.ok, true);
  assert.equal(inMemory.kind, 'record-only');
  assert.equal(inMemory.output, null);
  assert.equal(inMemory.record.approved, true);
  assert.equal(inMemory.record.releaseIssue.draft, null);
  assert.equal(validateWs32DecisionRecord(inMemory.record, { review }).ok, true);

  const outputDir = join(temp, 'decision-bundle');
  const recorded = await recordWs32Decision({
    root: ROOT,
    bundleDirectory: bundleDir,
    reviewPath,
    decisionPath,
    outputDirectory: outputDir
  });
  assert.equal(recorded.kind, 'decision-bundle');
  assert.ok(recorded.output);
  assert.equal(recorded.output.directory, outputDir);
  assert.equal(recorded.output.releaseIssueRequested, false);
  assert.equal(recorded.output.releaseIssueCreated, false);
  assert.equal(recorded.output.files.length, 5);
  assert.ok(existsSync(join(outputDir, 'review.json')));
  assert.ok(existsSync(join(outputDir, 'review.md')));
  assert.ok(existsSync(join(outputDir, 'decision-record.json')));
  assert.ok(existsSync(join(outputDir, 'decision-record.md')));
  assert.ok(existsSync(join(outputDir, 'manifest.json')));

  const verified = await verifyWs32DecisionBundle({
    directory: outputDir,
    root: ROOT,
    bundleDirectory: bundleDir
  });
  assert.equal(verified.ok, true, verified.formattedErrors.join('\n'));
  assert.equal(verified.bundleVerified, true);
  assert.equal(verified.manifestVerified, true);
  assert.equal(verified.recordVerified, true);
  assert.equal(verified.exactCommit, HEAD);
  assert.equal(verified.handoffDigest, review.artifact.handoffDigest);
  assert.equal(verified.reviewDigest, review.reviewDigest);
  assert.equal(verified.recordDigest, recorded.record.recordDigest);
  assert.equal(verified.decision, 'approved');
  assert.equal(verified.approved, true);
  assert.equal(verified.releaseIssueRequested, false);
  assert.equal(verified.releaseIssueCreated, false);
  assert.equal(verified.productionReady, false);
  assert.equal(verified.filesChecked, 4);
  assert.ok(Object.values(verified.effects).every(value => value === false));

  const verifiedPlain = await verifyWs32DecisionBundle({ directory: outputDir, root: ROOT });
  assert.equal(verifiedPlain.ok, true, verifiedPlain.formattedErrors.join('\n'));

  for (const [options, pattern] of [
    [{ expectedCommit: '0'.repeat(40) }, /stale_commit/],
    [{ expectedReviewDigest: 'f'.repeat(64) }, /stale_review_digest/],
    [{ expectedHandoffDigest: 'f'.repeat(64) }, /stale_handoff_digest/],
    [{ expectedRecordDigest: 'f'.repeat(64) }, /stale_record_digest/],
    [{ expectedMatrixSha256: 'f'.repeat(64) }, /stale_matrix_digest/]
  ]) {
    const result = await verifyWs32DecisionBundle({ directory: outputDir, root: ROOT, ...options });
    assert.equal(result.ok, false, JSON.stringify(options));
    assert.match(result.formattedErrors.join('\n'), pattern, JSON.stringify(options));
  }

  // Tampered markdown and extra files are refused.
  const tamperedDir = join(temp, 'tampered-bundle');
  cpSync(outputDir, tamperedDir, { recursive: true });
  const recordMdPath = join(tamperedDir, 'decision-record.md');
  await writeFile(recordMdPath, Buffer.concat([await readFile(recordMdPath), Buffer.from('\ntampered\n')]));
  const tamperedMd = await verifyWs32DecisionBundle({ directory: tamperedDir, root: ROOT });
  assert.equal(tamperedMd.ok, false);
  assert.match(tamperedMd.formattedErrors.join('\n'), /bundle_file_mismatch|bundle_record_markdown_mismatch/);
  await writeFile(join(tamperedDir, 'unexpected.txt'), 'extra');
  const extraFile = await verifyWs32DecisionBundle({ directory: tamperedDir, root: ROOT });
  assert.equal(extraFile.ok, false);
  assert.match(extraFile.formattedErrors.join('\n'), /unexpected file|bundle_file_mismatch/);

  // A tampered WS31 bundle is refused by live artifact re-verification.
  const badWs31 = join(temp, 'bad-ws31');
  cpSync(bundleDir, badWs31, { recursive: true });
  const badPreview = join(badWs31, 'examples', 'preview', 'index.html');
  await writeFile(badPreview, Buffer.concat([await readFile(badPreview), Buffer.from('<!-- changed -->')]));
  const badArtifact = await verifyWs32DecisionBundle({
    directory: outputDir,
    root: ROOT,
    bundleDirectory: badWs31
  });
  assert.equal(badArtifact.ok, false);
  assert.match(badArtifact.formattedErrors.join('\n'), /bundle_invalid|bundle_file_mismatch|artifact/);

  // Stale review or mismatched decision never creates an output directory.
  const badReviewPath = join(temp, 'bad-review.json');
  const badReview = clone(review);
  badReview.status = 'owner-approved';
  await writeFile(badReviewPath, JSON.stringify(badReview, null, 2));
  const noDir = join(temp, 'must-not-exist');
  await assert.rejects(
    () => recordWs32Decision({
      root: ROOT,
      bundleDirectory: bundleDir,
      reviewPath: badReviewPath,
      decisionPath,
      outputDirectory: noDir
    }),
    error => error.code === 'invalid_review' || error.code === 'invalid_options'
  );
  assert.equal(existsSync(noDir), false);

  const badDecisionPath = join(temp, 'bad-decision.json');
  await writeFile(badDecisionPath, JSON.stringify(ownerDecision(review, {
    reviewDigest: 'f'.repeat(64)
  }), null, 2));
  await assert.rejects(
    () => recordWs32Decision({
      root: ROOT,
      bundleDirectory: bundleDir,
      reviewPath,
      decisionPath: badDecisionPath,
      outputDirectory: noDir
    }),
    error => error.code === 'invalid_owner_decision' || error.code === 'stale_review_digest'
  );
  assert.equal(existsSync(noDir), false);

  // An owner-requested approved release issue is drafted locally, never created.
  const requestDecisionPath = join(temp, 'decision-request.json');
  await writeFile(requestDecisionPath, JSON.stringify(ownerDecision(review, {
    requestSeparateReleaseIssue: true
  }), null, 2));
  const requestDir = join(temp, 'requested-bundle');
  const requestedRecord = await recordWs32Decision({
    root: ROOT,
    bundleDirectory: bundleDir,
    reviewPath,
    decisionPath: requestDecisionPath,
    outputDirectory: requestDir
  });
  assert.equal(requestedRecord.record.releaseIssue.requestedByOwner, true);
  assert.equal(requestedRecord.record.releaseIssue.draft.created, false);
  assert.equal(requestedRecord.record.releaseIssue.draft.autoCreated, false);
  assert.equal(requestedRecord.record.releaseIssue.draft.providerCalls, false);
  assert.equal(existsSync(join(requestDir, 'release-issue-request.json')), false);
  const requestedVerify = await verifyWs32DecisionBundle({
    directory: requestDir,
    root: ROOT,
    bundleDirectory: bundleDir
  });
  assert.equal(requestedVerify.ok, true, requestedVerify.formattedErrors.join('\n'));
  assert.equal(requestedVerify.releaseIssueRequested, true);
  assert.equal(requestedVerify.releaseIssueCreated, false);
  assert.match(await readFile(join(requestDir, 'decision-record.md'), 'utf8'), /has \*\*not\*\* been created/);

  // Review packet writer refuses existing directories and writes only a new one.
  const reviewDir = join(temp, 'review-packet');
  await writeWs32ReviewPacket({ review, outputDirectory: reviewDir });
  assert.ok(existsSync(join(reviewDir, 'review.json')));
  assert.ok(existsSync(join(reviewDir, 'review.md')));
  await assert.rejects(
    () => writeWs32ReviewPacket({ review, outputDirectory: reviewDir }),
    error => error.code === 'output_exists'
  );
});

test('WS32 CLI review, record and verify handle decisions, stale evidence and owner-requested release issues', async (t) => {
  const bundleDir = await getBundleDir();
  const matrixBefore = readFileSync(MATRIX_PATH);
  const matrixShaBefore = sha256(matrixBefore);
  const temp = await withTemp(t, 'ws32-cli-');

  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /No auto-promotion, deployment, publication, provider call, spend, OAuth scope/);
  assert.match(help.stdout, /release issue is drafted only when the owner decision explicitly requests it/);

  for (const [args, code] of [
    [['deploy'], 'unknown_command'],
    [['review'], 'artifact_required'],
    [['review', '--bundle', bundleDir, '--handoff', join(bundleDir, 'handoff.json')], 'artifact_required'],
    [['review', '--bundle', bundleDir, '--decision', 'x.json'], 'unknown_option'],
    [['review', '--bundle', bundleDir, '--summary'], 'unknown_option'],
    [['record', '--bundle', bundleDir, '--review', 'r.json'], 'invalid_options'],
    [['verify'], 'output_required'],
    [['verify', '--out', temp, '--bundle', bundleDir, '--handoff', join(bundleDir, 'handoff.json')], 'artifact_conflict'],
    [['verify', '--out', temp, '--review', 'r.json'], 'unknown_option'],
    [['review', '--bundle'], 'invalid_options']
  ]) {
    const result = runCli(args, 30000);
    assert.equal(result.status, 1, args.join(' '));
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.schema, 'launch-and-own/ws32-cli');
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, code, args.join(' ') + ' -> ' + result.stdout);
  }

  // CLI review writes a brand-new review packet and prints the exact review JSON.
  const reviewDir = join(temp, 'review-packet');
  const reviewRun = runCli(['review', '--bundle', bundleDir, '--out', reviewDir]);
  assert.equal(reviewRun.status, 0, reviewRun.stderr || reviewRun.stdout.slice(0, 500));
  assert.equal(reviewRun.stderr, '');
  const review = JSON.parse(reviewRun.stdout);
  assert.equal(review.schema, WS32_REVIEW_SCHEMA);
  assert.equal(review.ok, true);
  assert.equal(review.status, 'pending-owner-decision');
  assert.equal(review.exactCommit, HEAD);
  assert.equal(review.ownerDecisionRecorded, false);
  assert.equal(review.autoPromoted, false);
  assert.equal(review.deployment, false);
  assert.equal(review.spend, false);
  assert.equal(review.providerCalls, false);
  assert.equal(review.releaseMatrixChanged, false);
  assert.equal(review.reviewSections.originalDesigns.ok, true);
  assert.equal(review.reviewSections.customerOwnership.ok, true);
  assert.equal(review.reviewSections.rollback.ok, true);
  assert.ok(existsSync(join(reviewDir, 'review.json')));
  assert.ok(existsSync(join(reviewDir, 'review.md')));
  const reviewJsonText = await readFile(join(reviewDir, 'review.json'), 'utf8');
  assert.deepEqual(JSON.parse(reviewJsonText), review);

  const reviewExisting = runCli(['review', '--bundle', bundleDir, '--out', reviewDir], 30000);
  assert.equal(reviewExisting.status, 1);
  assert.equal(JSON.parse(reviewExisting.stdout).error.code, 'output_exists');
  assert.equal(await readFile(join(reviewDir, 'review.json'), 'utf8'), reviewJsonText);

  const reviewHandoffDir = join(temp, 'review-handoff');
  const reviewHandoff = runCli(['review', '--handoff', join(bundleDir, 'handoff.json'), '--out', reviewHandoffDir]);
  assert.equal(reviewHandoff.status, 0, reviewHandoff.stdout);
  const handoffReview = JSON.parse(reviewHandoff.stdout);
  assert.equal(handoffReview.artifactVerification.mode, 'handoff');
  assert.equal(handoffReview.ok, true);

  // Approved decision without release issue request records and verifies.
  const decisionPath = join(temp, 'decision-approved.json');
  await writeFile(decisionPath, JSON.stringify(ownerDecision(review), null, 2) + '\n');
  const decisionDir = join(temp, 'decision-approved');
  const recordRun = runCli([
    'record', '--bundle', bundleDir,
    '--review', join(reviewDir, 'review.json'),
    '--decision', decisionPath,
    '--out', decisionDir
  ]);
  assert.equal(recordRun.status, 0, recordRun.stderr || recordRun.stdout.slice(0, 800));
  assert.equal(recordRun.stderr, '');
  const recorded = JSON.parse(recordRun.stdout);
  assert.equal(recorded.ok, true);
  assert.equal(recorded.kind, 'decision-bundle');
  assert.equal(recorded.record.approved, true);
  assert.equal(recorded.record.releaseIssue.requestedByOwner, false);
  assert.equal(recorded.record.releaseIssue.draft, null);
  assert.equal(recorded.output.releaseIssueCreated, false);
  assert.ok(existsSync(join(decisionDir, 'decision-record.json')));
  assert.ok(existsSync(join(decisionDir, 'manifest.json')));

  const verifyRun = runCli(['verify', '--out', decisionDir, '--bundle', bundleDir]);
  assert.equal(verifyRun.status, 0, verifyRun.stderr || verifyRun.stdout.slice(0, 800));
  const verified = JSON.parse(verifyRun.stdout);
  assert.equal(verified.ok, true);
  assert.equal(verified.manifestVerified, true);
  assert.equal(verified.recordVerified, true);
  assert.equal(verified.exactCommit, HEAD);
  assert.equal(verified.decision, 'approved');
  assert.equal(verified.approved, true);
  assert.equal(verified.releaseIssueCreated, false);
  assert.equal(verified.productionReady, false);
  assert.ok(Object.values(verified.effects).every(value => value === false));

  for (const [options, pattern] of [
    [['--expected-commit', '0'.repeat(40)], /stale_commit/],
    [['--expected-review-digest', 'f'.repeat(64)], /stale_review_digest/],
    [['--expected-handoff-digest', 'f'.repeat(64)], /stale_handoff_digest/],
    [['--expected-record-digest', 'f'.repeat(64)], /stale_record_digest/]
  ]) {
    const stale = runCli(['verify', '--out', decisionDir, '--bundle', bundleDir, ...options]);
    assert.equal(stale.status, 1, options.join(' '));
    const payload = JSON.parse(stale.stdout);
    assert.equal(payload.ok, false);
    assert.match(payload.formattedErrors.join('\n'), pattern, options.join(' '));
  }

  // Handoff-only CLI flow records and verifies without claiming bundle verification.
  const handoffDecisionPath = join(temp, 'decision-handoff.json');
  await writeFile(handoffDecisionPath, JSON.stringify(ownerDecision(handoffReview, {
    decision: 'changes-requested'
  }), null, 2) + '\n');
  const handoffDecisionDir = join(temp, 'decision-handoff');
  const handoffRecord = runCli([
    'record', '--handoff', join(bundleDir, 'handoff.json'),
    '--review', join(reviewHandoffDir, 'review.json'),
    '--decision', handoffDecisionPath,
    '--out', handoffDecisionDir
  ]);
  assert.equal(handoffRecord.status, 0, handoffRecord.stdout.slice(0, 800));
  const handoffRecorded = JSON.parse(handoffRecord.stdout);
  assert.equal(handoffRecorded.record.approved, false);
  assert.equal(handoffRecorded.record.decision, 'changes-requested');
  assert.equal(handoffRecorded.record.releaseIssue.draft, null);
  const handoffVerify = runCli([
    'verify', '--out', handoffDecisionDir,
    '--handoff', join(bundleDir, 'handoff.json')
  ]);
  assert.equal(handoffVerify.status, 0, handoffVerify.stdout.slice(0, 800));
  const handoffVerified = JSON.parse(handoffVerify.stdout);
  assert.equal(handoffVerified.ok, true);
  assert.equal(handoffVerified.approved, false);
  assert.equal(handoffVerified.decision, 'changes-requested');

  // Owner explicitly requests a separate release issue on an approved decision:
  // the CLI drafts it locally with created:false and performs no filing call.
  const requestDecisionPath = join(temp, 'decision-request.json');
  await writeFile(requestDecisionPath, JSON.stringify(ownerDecision(review, {
    requestSeparateReleaseIssue: true
  }), null, 2) + '\n');
  const requestDir = join(temp, 'decision-request');
  const requestRecord = runCli([
    'record', '--bundle', bundleDir,
    '--review', join(reviewDir, 'review.json'),
    '--decision', requestDecisionPath,
    '--out', requestDir
  ]);
  assert.equal(requestRecord.status, 0, requestRecord.stdout.slice(0, 800));
  const requested = JSON.parse(requestRecord.stdout);
  assert.equal(requested.ok, true);
  assert.equal(requested.record.releaseIssue.requestedByOwner, true);
  assert.equal(requested.record.releaseIssue.draft.schema, WS32_RELEASE_ISSUE_SCHEMA);
  assert.equal(requested.record.releaseIssue.draft.created, false);
  assert.equal(requested.record.releaseIssue.draft.autoCreated, false);
  assert.equal(requested.record.releaseIssue.draft.providerCalls, false);
  assert.equal(requested.output.releaseIssueRequested, true);
  assert.equal(requested.output.releaseIssueCreated, false);
  assert.equal(existsSync(join(requestDir, 'release-issue-request.json')), false);
  const requestVerify = runCli(['verify', '--out', requestDir, '--bundle', bundleDir]);
  assert.equal(requestVerify.status, 0, requestVerify.stdout.slice(0, 800));
  const requestVerified = JSON.parse(requestVerify.stdout);
  assert.equal(requestVerified.ok, true);
  assert.equal(requestVerified.releaseIssueRequested, true);
  assert.equal(requestVerified.releaseIssueCreated, false);
  assert.match(await readFile(join(requestDir, 'decision-record.md'), 'utf8'), /has \*\*not\*\* been created/);

  // Non-approved decision requesting a release issue is refused and writes nothing.
  const badRequestPath = join(temp, 'decision-bad-request.json');
  await writeFile(badRequestPath, JSON.stringify(ownerDecision(review, {
    decision: 'changes-requested',
    requestSeparateReleaseIssue: true
  }), null, 2) + '\n');
  const badRequestDir = join(temp, 'decision-bad-request');
  const badRequestRun = runCli([
    'record', '--bundle', bundleDir,
    '--review', join(reviewDir, 'review.json'),
    '--decision', badRequestPath,
    '--out', badRequestDir
  ]);
  assert.equal(badRequestRun.status, 1);
  const badRequestPayload = JSON.parse(badRequestRun.stdout);
  assert.equal(badRequestPayload.ok, false);
  assert.match(JSON.stringify(badRequestPayload), /release_issue_requires_approved_decision/);
  assert.equal(existsSync(badRequestDir), false);

  // Stale/tampered artifact or review is refused without writing the output directory.
  const tamperedBundle = join(temp, 'tampered-ws31');
  cpSync(bundleDir, tamperedBundle, { recursive: true });
  const tamperedPreview = join(tamperedBundle, 'examples', 'preview', 'index.html');
  await writeFile(tamperedPreview, Buffer.concat([await readFile(tamperedPreview), Buffer.from('<!-- tampered -->')]));
  const tamperedOut = join(temp, 'tampered-out');
  const tamperedRun = runCli([
    'record', '--bundle', tamperedBundle,
    '--review', join(reviewDir, 'review.json'),
    '--decision', decisionPath,
    '--out', tamperedOut
  ]);
  assert.equal(tamperedRun.status, 1);
  const tamperedPayload = JSON.parse(tamperedRun.stdout);
  assert.equal(tamperedPayload.ok, false);
  assert.equal(tamperedPayload.error.code, 'bundle_invalid');
  assert.equal(existsSync(tamperedOut), false);

  const tamperedReviewPath = join(temp, 'tampered-review.json');
  const tamperedReview = clone(review);
  tamperedReview.autoPromoted = true;
  await writeFile(tamperedReviewPath, JSON.stringify(tamperedReview, null, 2));
  const badReviewOut = join(temp, 'bad-review-out');
  const badReviewRun = runCli([
    'record', '--bundle', bundleDir,
    '--review', tamperedReviewPath,
    '--decision', decisionPath,
    '--out', badReviewOut
  ]);
  assert.equal(badReviewRun.status, 1);
  assert.equal(JSON.parse(badReviewRun.stdout).ok, false);
  assert.equal(existsSync(badReviewOut), false);

  const staleReviewRun = runCli([
    'record', '--bundle', bundleDir,
    '--review', join(reviewDir, 'review.json'),
    '--decision', decisionPath,
    '--out', join(temp, 'stale-out'),
    '--expected-review-digest', 'f'.repeat(64)
  ]);
  assert.equal(staleReviewRun.status, 1);
  assert.equal(JSON.parse(staleReviewRun.stdout).ok, false);
  assert.equal(existsSync(join(temp, 'stale-out')), false);

  // Verify refuses a tampered bundle copy and a tampered decision bundle.
  const tamperedVerify = runCli(['verify', '--out', decisionDir, '--bundle', tamperedBundle]);
  assert.equal(tamperedVerify.status, 1);
  assert.equal(JSON.parse(tamperedVerify.stdout).ok, false);

  // No command changed the release matrix or repository files.
  assert.deepEqual(readFileSync(MATRIX_PATH), matrixBefore);
  assert.equal(sha256(readFileSync(MATRIX_PATH)), matrixShaBefore);
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: ROOT,
    encoding: 'utf8'
  }).stdout.trim();
  assert.equal(status, '', 'WS32 commands must not modify repository files');
});

test('WS32 recordWs32Decision refuses dirty checkouts and existing output directories', async (t) => {
  const bundleDir = await getBundleDir();
  const review = await getReview();
  const temp = await withTemp(t, 'ws32-dirty-');
  const reviewPath = join(temp, 'review.json');
  const decisionPath = join(temp, 'decision.json');
  await writeFile(reviewPath, JSON.stringify(review, null, 2));
  await writeFile(decisionPath, JSON.stringify(ownerDecision(review), null, 2));

  // Existing directory is refused before running anything.
  await assert.rejects(
    () => recordWs32Decision({
      root: ROOT,
      bundleDirectory: bundleDir,
      reviewPath,
      decisionPath,
      outputDirectory: temp
    }),
    error => error.code === 'output_exists'
  );
  // Missing parent is refused without creating a directory.
  await assert.rejects(
    () => recordWs32Decision({
      root: ROOT,
      bundleDirectory: bundleDir,
      reviewPath,
      decisionPath,
      outputDirectory: join(temp, 'missing-parent', 'bundle')
    }),
    error => error.code === 'output_parent_missing'
  );

  // Dirty checkout (untracked file in the snapshot) is refused by live review.
  const dirtyMarker = join(ROOT, 'ws32-dirty-marker.txt');
  writeFileSync(dirtyMarker, 'dirty');
  t.after(() => rmSync(dirtyMarker, { force: true }));
  await assert.rejects(
    () => reviewWs32Artifact({ root: ROOT, bundleDirectory: bundleDir }),
    error => error.code === 'dirty_worktree'
  );
  rmSync(dirtyMarker, { force: true });
});
