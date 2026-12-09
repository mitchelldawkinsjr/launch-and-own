// Stored, single-use owner decisions for the file-publication adapters.
//
// A review digest proves the plan did not change. It is not an owner decision,
// and a GitHub token is not an approval. Before SEO or redirects may open,
// merge or revert a pull request, the wiring must store one decision that binds
// this exact review (service, tenant, repository, base commit, proposal digest
// and every reviewed file digest) to one single-use decision id. The adapter
// consumes that stored decision and re-checks live tenant authorization; it
// never treats a locally built envelope or the token as authority.
import { digestOf, deepFreeze, isDigest } from '../../src/ws2-provisioning/index.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';

export const EXISTING_DECISION_VERSION = 1;
export const EXISTING_DECISION_KIND = 'launch-and-own-existing-publication-decision';
export const EXISTING_DECISION_KINDS = Object.freeze(['publish', 'merge', 'revert']);

const DECISION_ID = /^[a-f0-9]{32}$/;
const MAX_DECISION_LIFETIME_SECONDS = 60 * 60;
const BODY_KEYS = Object.freeze([
  'approvalDigest', 'baseCommitSha', 'decision', 'decisionId', 'expiresAt', 'files',
  'issuedAt', 'jobId', 'kind', 'merge', 'proposalDigest', 'receiptDigest',
  'repositoryId', 'resourceKey', 'reviewDigest', 'service', 'singleUse', 'v'
]);
const FILE_KEYS = Object.freeze(['bytes', 'path', 'sha256']);

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function exactFiles(value) {
  return Array.isArray(value) && value.length > 0 && value.every(file =>
    exactKeys(file, FILE_KEYS) && typeof file.path === 'string' && file.path.length > 0 &&
    typeof file.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(file.sha256) &&
    Number.isSafeInteger(file.bytes) && file.bytes > 0);
}

function reviewFiles(review) {
  return review.publication.files.map(file => Object.freeze({
    path: file.path,
    sha256: file.sha256.toLowerCase(),
    bytes: file.bytes
  }));
}

/**
 * Build the exact decision envelope the wiring stores after the owner approves
 * this review. `receipt` is required only for a revert decision: it binds the
 * withdrawal to the exact publication that was applied.
 */
export function buildPublicationDecision({
  review, decision, decisionId, issuedAt, expiresAt, receipt = null
} = {}) {
  assertExistingReviewUnchanged(review);
  if (!EXISTING_DECISION_KINDS.includes(decision)) refuse('publication_decision_kind_invalid');
  if (typeof decisionId !== 'string' || !DECISION_ID.test(decisionId))
    refuse('publication_decision_id_invalid');
  if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= issuedAt || expiresAt - issuedAt > MAX_DECISION_LIFETIME_SECONDS)
    refuse('publication_decision_window_invalid');
  if (decision === 'revert' && !isPlainObject(receipt)) refuse('publication_receipt_required');
  if (decision !== 'revert' && receipt !== null) refuse('publication_receipt_not_allowed');

  const body = {
    v: EXISTING_DECISION_VERSION,
    kind: EXISTING_DECISION_KIND,
    decision,
    decisionId,
    jobId: review.site.jobId,
    service: review.service,
    resourceKey: review.resourceKey,
    reviewDigest: review.reviewDigest,
    proposalDigest: review.publication.proposalDigest,
    repositoryId: review.publication.repositoryId,
    baseCommitSha: review.site.baseCommitSha,
    files: reviewFiles(review),
    merge: decision === 'merge',
    receiptDigest: decision === 'revert' ? digestOf(receipt) : null,
    issuedAt,
    expiresAt,
    singleUse: true
  };
  return deepFreeze({ ...body, approvalDigest: digestOf(body) });
}

/**
 * Recompute and verify a stored decision against the exact review (and, for a
 * revert, the exact applied receipt). A digest over a locally built envelope is
 * not accepted on its own: the caller must first read the envelope from the
 * trusted decision store, then pass it here.
 */
export function verifyPublicationDecision({
  decision, review, receipt = null, expected, now = Math.floor(Date.now() / 1000)
} = {}) {
  const fail = code => Object.freeze({ ok: false, code });
  if (!Number.isSafeInteger(now) || now < 1) return fail('publication_decision_time_invalid');
  if (!exactKeys(decision, BODY_KEYS) || decision.v !== EXISTING_DECISION_VERSION ||
      decision.kind !== EXISTING_DECISION_KIND || decision.singleUse !== true)
    return fail('publication_decision_invalid');
  if (!EXISTING_DECISION_KINDS.includes(decision.decision) ||
      (expected !== undefined && decision.decision !== expected))
    return fail('publication_decision_kind_changed');
  if (typeof decision.decisionId !== 'string' || !DECISION_ID.test(decision.decisionId) ||
      !isDigest(decision.approvalDigest) || !isDigest(decision.reviewDigest) ||
      !isDigest(decision.proposalDigest) ||
      (decision.receiptDigest !== null && !isDigest(decision.receiptDigest)))
    return fail('publication_decision_invalid');
  if (!Number.isSafeInteger(decision.issuedAt) || !Number.isSafeInteger(decision.expiresAt) ||
      decision.expiresAt <= decision.issuedAt ||
      decision.expiresAt - decision.issuedAt > MAX_DECISION_LIFETIME_SECONDS)
    return fail('publication_decision_time_invalid');
  if (now < decision.issuedAt) return fail('publication_decision_not_yet_valid');
  if (now >= decision.expiresAt) return fail('publication_decision_expired');
  if (decision.merge !== (decision.decision === 'merge'))
    return fail('publication_decision_kind_changed');

  try { assertExistingReviewUnchanged(review); } catch { return fail('review_changed'); }
  if (!review?.publication || decision.jobId !== review.site.jobId ||
      decision.service !== review.service || decision.resourceKey !== review.resourceKey ||
      decision.reviewDigest !== review.reviewDigest ||
      decision.proposalDigest !== review.publication.proposalDigest ||
      decision.repositoryId !== review.publication.repositoryId ||
      decision.baseCommitSha !== review.site.baseCommitSha)
    return fail('review_changed');
  const expectedFiles = reviewFiles(review);
  if (!exactFiles(decision.files) || decision.files.length !== expectedFiles.length ||
      decision.files.some((file, index) =>
        file.path !== expectedFiles[index].path ||
        file.sha256.toLowerCase() !== expectedFiles[index].sha256 ||
        file.bytes !== expectedFiles[index].bytes))
    return fail('publication_files_changed');

  if (decision.decision === 'revert') {
    if (!isPlainObject(receipt) || !isDigest(decision.receiptDigest) ||
        decision.receiptDigest !== digestOf(receipt))
      return fail('publication_receipt_changed');
  } else if (decision.receiptDigest !== null) {
    return fail('publication_decision_invalid');
  }

  const { approvalDigest, ...body } = decision;
  if (digestOf(body) !== approvalDigest) return fail('publication_decision_changed');
  return deepFreeze({
    ok: true,
    decisionId: decision.decisionId,
    decision: decision.decision,
    approvalDigest,
    reviewDigest: decision.reviewDigest,
    proposalDigest: decision.proposalDigest,
    baseCommitSha: decision.baseCommitSha
  });
}

export function publicationDecisionDigest(decision) {
  const { approvalDigest: stored, ...body } = decision ?? {};
  return stored ?? digestOf(body);
}

export const EXISTING_DECISION_BODY_KEYS = BODY_KEYS;
export const EXISTING_DECISION_FILE_KEYS = FILE_KEYS;
