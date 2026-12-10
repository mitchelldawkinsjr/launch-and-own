// WS15 — release-matrix proposals and orchestration review.
//
// WS15 never edits `distribution/release-matrix.json`. It builds an exact,
// digest-bound proposal, refuses a promotion that the distribution gate would
// reject, and applies the change only in memory once an orchestration reviewer
// approved that exact digest with public product-repo evidence.
//
// The review rules mirror `docs/AGENT_DISTRIBUTION_RELEASE.md`:
//   - external beta and public need independent-live verification;
//   - public also needs recorded explicit owner release approval;
//   - only the orchestration owner reviews a matrix change;
//   - evidence is a public issue or pull-request link, never a credential.

import { SERVICE_IDS, deepFreeze, digestOf } from '../../src/ws2-provisioning/index.mjs';
import { validateDistributionMatrix } from '../../distribution/release-gates.mjs';
import { refuse } from './errors.mjs';
import {
  exactKeys,
  isPlainObject,
  isoOrRefuse,
  oneOf,
  textOrRefuse,
  uniqueStrings
} from './guards.mjs';
import {
  assertPublicEvidenceUrls,
  assertRedacted,
  isPublicEvidenceUrl
} from './redaction.mjs';
import {
  MATRIX_ACCESS,
  MATRIX_DECISIONS,
  MATRIX_IMPLEMENTATION,
  MATRIX_PROPOSAL_KIND,
  MATRIX_REVIEW_KIND,
  MATRIX_VERIFICATION,
  RELEASE_VERSION,
  REVIEWER_ROLES
} from './criteria.mjs';

const SURFACE_ID = /^[a-z][a-z0-9_]{2,40}$/;
const EVIDENCE_REF = /^[a-z0-9][a-z0-9._:/-]{2,120}$/i;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const OWNER_APPROVAL_KEYS = Object.freeze(['evidence', 'approvedAt', 'proposalDigest']);

const ACCESS_ORDER = Object.freeze(MATRIX_ACCESS);
const IMPLEMENTATION_ORDER = Object.freeze(MATRIX_IMPLEMENTATION);
const VERIFICATION_ORDER = Object.freeze(MATRIX_VERIFICATION);

const TARGET_KEYS = Object.freeze(['implementation', 'access', 'verification']);
const PROPOSAL_KEYS = Object.freeze([
  'v', 'kind', 'service', 'surface', 'label', 'before', 'after', 'evidenceRefs',
  'rationale', 'blockers', 'baseDigest', 'digest', 'requiresReview'
]);
const REVIEW_KEYS = Object.freeze([
  'v', 'kind', 'proposalDigest', 'service', 'surface', 'decision', 'reviewer',
  'decidedAt', 'rationale', 'publicEvidence'
]);
const REVIEWER_KEYS = Object.freeze(['role', 'independent']);

export function matrixDigest(matrix) {
  if (!isPlainObject(matrix) || !isPlainObject(matrix.surfaces)) {
    refuse('invalid_release_matrix', 'A release matrix has a schema and surfaces');
  }
  return digestOf({ schemaVersion: matrix.schemaVersion, surfaces: matrix.surfaces });
}

function normalizeTarget(target) {
  if (!exactKeys(target, TARGET_KEYS)) {
    refuse('invalid_matrix_target', 'A matrix target names implementation, access and verification');
  }
  if (!oneOf(target.implementation, MATRIX_IMPLEMENTATION) ||
      !oneOf(target.access, MATRIX_ACCESS) ||
      !oneOf(target.verification, MATRIX_VERIFICATION)) {
    refuse('invalid_matrix_target', 'A matrix target uses the reviewed stage vocabulary');
  }
  const verificationTooWeak =
    (target.access === 'hosted_beta' &&
      !['owner_live', 'independent_live'].includes(target.verification)) ||
    (['external_beta', 'public'].includes(target.access) &&
      target.verification !== 'independent_live');
  if (verificationTooWeak) {
    refuse('matrix_verification_too_weak',
      'Hosted beta needs owner-live evidence; external beta and public need independent-live evidence');
  }
  if (['external_beta', 'public'].includes(target.access) && target.implementation !== 'deployed') {
    refuse('matrix_access_before_deployment', 'Access cannot be advertised before a deployed implementation');
  }
  return Object.freeze({
    implementation: target.implementation,
    access: target.access,
    verification: target.verification
  });
}

function assertForward(before, after) {
  if (IMPLEMENTATION_ORDER.indexOf(after.implementation) <
      IMPLEMENTATION_ORDER.indexOf(before.implementation)) {
    refuse('matrix_implementation_downgrade',
      'A promotion does not move an implementation backwards; use a rollback plan');
  }
  if (ACCESS_ORDER.indexOf(after.access) < ACCESS_ORDER.indexOf(before.access)) {
    refuse('matrix_access_downgrade',
      'A promotion does not reduce access; use a rollback plan');
  }
  if (VERIFICATION_ORDER.indexOf(after.verification) <
      VERIFICATION_ORDER.indexOf(before.verification)) {
    refuse('matrix_verification_downgrade',
      'A promotion does not discard stronger verification; use a rollback plan');
  }
  if (before.implementation === after.implementation &&
      before.access === after.access &&
      before.verification === after.verification) {
    refuse('matrix_update_noop', 'The proposal would not change the release matrix');
  }
}

/**
 * Build the exact matrix proposal. `evidenceRefs` are redacted tokens (a
 * service, pilot source and date); the public links are supplied by the
 * orchestration reviewer at decision time.
 */
export function proposeMatrixUpdate({
  matrix,
  surface,
  service,
  target,
  label = null,
  evidenceRefs = [],
  rationale,
  blockers = []
} = {}) {
  if (!isPlainObject(matrix) || !isPlainObject(matrix.surfaces)) {
    refuse('invalid_release_matrix', 'A release matrix has a schema and surfaces');
  }
  if (typeof surface !== 'string' || !SURFACE_ID.test(surface)) {
    refuse('invalid_surface', 'A proposal names one release-matrix surface');
  }
  if (!oneOf(service, SERVICE_IDS)) {
    refuse('unknown_service', 'A proposal names a service the catalogue knows');
  }
  const after = normalizeTarget(target);
  const existing = Object.hasOwn(matrix.surfaces, surface) ? matrix.surfaces[surface] : null;
  let nextLabel;
  if (existing) {
    nextLabel = label ?? existing.label;
    assertForward({
      implementation: existing.implementation,
      access: existing.access,
      verification: existing.verification
    }, after);
  } else {
    if (typeof label !== 'string' || label.length < 2 || label.length > 80) {
      refuse('invalid_surface_label', 'A new surface needs a safe display label');
    }
    nextLabel = label;
    if (after.access !== 'not_available' && after.implementation !== 'deployed') {
      refuse('matrix_access_before_deployment',
        'A new surface cannot advertise access before a deployed implementation');
    }
  }
  uniqueStrings(evidenceRefs, 'evidenceRefs', { min: 0, max: 16 });
  if (evidenceRefs.some(ref => !EVIDENCE_REF.test(ref))) {
    refuse('invalid_evidence_ref', 'Proposal evidence references are redacted tokens');
  }
  if (after.access !== 'not_available' && evidenceRefs.length === 0) {
    refuse('evidence_refs_missing', 'A promotion names at least one redacted evidence reference');
  }
  uniqueStrings(blockers, 'blockers', { min: 0, max: 12 });
  for (const blocker of blockers) {
    if (typeof blocker !== 'string' || blocker.length < 1 || blocker.length > 200) {
      refuse('invalid_blocker', 'A blocker is 1-200 characters of owner-facing text');
    }
  }
  textOrRefuse(rationale, 'rationale', { min: 10, max: 300 });

  const before = existing
    ? Object.freeze({
        implementation: existing.implementation,
        access: existing.access,
        verification: existing.verification
      })
    : null;
  const baseDigest = matrixDigest(matrix);
  const body = {
    v: RELEASE_VERSION,
    kind: MATRIX_PROPOSAL_KIND,
    service,
    surface,
    label: nextLabel,
    before,
    after,
    evidenceRefs: Object.freeze([...evidenceRefs]),
    rationale,
    blockers: Object.freeze([...blockers]),
    baseDigest
  };
  const proposal = Object.freeze({
    ...body,
    digest: digestOf(body),
    requiresReview: true
  });
  return validateMatrixProposal(proposal);
}

export function validateMatrixProposal(proposal) {
  if (!exactKeys(proposal, PROPOSAL_KEYS)) {
    refuse('invalid_matrix_proposal', 'A proposal has unexpected or missing fields');
  }
  if (proposal.v !== RELEASE_VERSION || proposal.kind !== MATRIX_PROPOSAL_KIND) {
    refuse('invalid_matrix_proposal', 'Unsupported proposal version or kind');
  }
  if (!oneOf(proposal.service, SERVICE_IDS) ||
      typeof proposal.surface !== 'string' || !SURFACE_ID.test(proposal.surface)) {
    refuse('invalid_matrix_proposal', 'A proposal names a known service and surface');
  }
  if (typeof proposal.label !== 'string' || proposal.label.length < 2 || proposal.label.length > 80) {
    refuse('invalid_matrix_proposal', 'A proposal carries a safe display label');
  }
  const after = normalizeTarget(proposal.after);
  if (proposal.before !== null) {
    const before = normalizeTarget(proposal.before);
    assertForward(before, after);
  }
  uniqueStrings(proposal.evidenceRefs, 'evidenceRefs', { min: 0, max: 16 });
  uniqueStrings(proposal.blockers, 'blockers', { min: 0, max: 12 });
  textOrRefuse(proposal.rationale, 'rationale', { min: 10, max: 300 });
  if (typeof proposal.baseDigest !== 'string' || !DIGEST_PATTERN.test(proposal.baseDigest) ||
      typeof proposal.digest !== 'string' || !DIGEST_PATTERN.test(proposal.digest)) {
    refuse('invalid_matrix_proposal', 'A proposal is bound to a base and proposal digest');
  }
  if (proposal.requiresReview !== true) {
    refuse('invalid_matrix_proposal', 'A matrix proposal always requires orchestration review');
  }
  const { digest, requiresReview, ...body } = proposal;
  if (digestOf(body) !== digest) {
    refuse('matrix_proposal_tampered', 'The proposal digest does not match its content');
  }
  assertRedacted(proposal, '$matrixProposal');
  return deepFreeze(proposal);
}

/**
 * Record the orchestration review of one exact proposal. The reviewer supplies
 * the public product-repo links the distribution gate requires; the review is
 * bound to the proposal digest, so an edited proposal no longer matches.
 */
export function reviewMatrixProposal({
  proposal,
  reviewer,
  decision,
  decidedAt,
  rationale,
  publicEvidence = []
} = {}) {
  const normalized = validateMatrixProposal(proposal);
  if (!oneOf(decision, MATRIX_DECISIONS)) {
    refuse('invalid_matrix_review', 'The review decision must be approved or rejected');
  }
  if (!exactKeys(reviewer, REVIEWER_KEYS) ||
      !oneOf(reviewer.role, REVIEWER_ROLES) ||
      reviewer.independent !== true) {
    refuse('review_role_not_allowed',
      'Only the orchestration owner, independent of the implementer, reviews a matrix change');
  }
  isoOrRefuse(decidedAt, 'decidedAt');
  textOrRefuse(rationale, 'rationale', { min: 10, max: 300 });
  let evidence;
  if (decision === 'approved') {
    evidence = assertPublicEvidenceUrls(publicEvidence, 'publicEvidence');
  } else {
    if (!Array.isArray(publicEvidence) || publicEvidence.length > 8 ||
        publicEvidence.some(url => !isPublicEvidenceUrl(url))) {
      refuse('invalid_public_evidence', 'Rejected evidence must still be a public product-repo link');
    }
    evidence = Object.freeze([...publicEvidence]);
  }
  const review = {
    v: RELEASE_VERSION,
    kind: MATRIX_REVIEW_KIND,
    proposalDigest: normalized.digest,
    service: normalized.service,
    surface: normalized.surface,
    decision,
    reviewer: Object.freeze({ role: reviewer.role, independent: true }),
    decidedAt,
    rationale,
    publicEvidence: evidence
  };
  return validateMatrixReview(review);
}

export function validateMatrixReview(review) {
  if (!exactKeys(review, REVIEW_KEYS)) {
    refuse('invalid_matrix_review', 'A matrix review has unexpected or missing fields');
  }
  if (review.v !== RELEASE_VERSION || review.kind !== MATRIX_REVIEW_KIND) {
    refuse('invalid_matrix_review', 'Unsupported review version or kind');
  }
  if (typeof review.proposalDigest !== 'string' || !DIGEST_PATTERN.test(review.proposalDigest)) {
    refuse('invalid_matrix_review', 'A review is bound to the exact proposal digest');
  }
  if (!oneOf(review.service, SERVICE_IDS) ||
      typeof review.surface !== 'string' || !SURFACE_ID.test(review.surface)) {
    refuse('invalid_matrix_review', 'A review names a known service and surface');
  }
  if (!oneOf(review.decision, MATRIX_DECISIONS)) {
    refuse('invalid_matrix_review', 'A review names an unknown decision');
  }
  if (!exactKeys(review.reviewer, REVIEWER_KEYS) ||
      !oneOf(review.reviewer.role, REVIEWER_ROLES) ||
      review.reviewer.independent !== true) {
    refuse('review_role_not_allowed', 'Only the orchestration owner reviews a matrix change');
  }
  isoOrRefuse(review.decidedAt, 'decidedAt');
  textOrRefuse(review.rationale, 'rationale', { min: 10, max: 300 });
  if (!Array.isArray(review.publicEvidence) || review.publicEvidence.length > 8 ||
      review.publicEvidence.some(url => !isPublicEvidenceUrl(url)) ||
      new Set(review.publicEvidence).size !== review.publicEvidence.length) {
    refuse('invalid_public_evidence', 'Review evidence is a unique list of public product-repo links');
  }
  if (review.decision === 'approved' && review.publicEvidence.length === 0) {
    refuse('public_evidence_missing', 'An approved matrix change names its public evidence');
  }
  // The public links are deliberately URLs; redact every other field.
  assertRedacted({
    proposalDigest: review.proposalDigest,
    service: review.service,
    surface: review.surface,
    decision: review.decision,
    reviewer: review.reviewer,
    decidedAt: review.decidedAt,
    rationale: review.rationale
  }, '$matrixReview');
  return deepFreeze(review);
}

/**
 * A public promotion needs a separate, explicit owner release approval. It is
 * bound to the exact proposal digest and carries its own public product-repo
 * link. The orchestration review cannot stand in for it.
 */
function normalizeOwnerReleaseApproval(approval, proposalDigest) {
  if (approval === null || approval === undefined) return null;
  if (!isPlainObject(approval) || !exactKeys(approval, OWNER_APPROVAL_KEYS)) {
    refuse('invalid_owner_release_approval',
      'An owner release approval names its evidence link, date and the exact proposal digest');
  }
  if (!isPublicEvidenceUrl(approval.evidence)) {
    refuse('invalid_owner_release_approval',
      'The owner approval evidence is a public product-repo issue or pull-request link');
  }
  isoOrRefuse(approval.approvedAt, 'ownerReleaseApproval.approvedAt');
  if (typeof approval.proposalDigest !== 'string' ||
      !DIGEST_PATTERN.test(approval.proposalDigest)) {
    refuse('invalid_owner_release_approval',
      'The owner approval is bound to a proposal digest');
  }
  if (approval.proposalDigest !== proposalDigest) {
    refuse('owner_release_approval_binding_mismatch',
      'The owner approved a different matrix proposal');
  }
  return Object.freeze({
    evidence: approval.evidence,
    approvedAt: approval.approvedAt,
    proposalDigest: approval.proposalDigest
  });
}

/**
 * Apply an approved proposal in memory. It refuses a stale base matrix, a
 * digest mismatch, a rejected review, a non-orchestration reviewer, a public
 * promotion without an explicit owner release approval, and any resulting
 * matrix the distribution gate would reject. It returns the new matrix value
 * and the patch; it never writes a file.
 */
export function applyMatrixProposal({
  proposal,
  review,
  matrix,
  ownerReleaseApproval = null
} = {}) {
  const normalized = validateMatrixProposal(proposal);
  const acceptance = validateMatrixReview(review);
  if (acceptance.decision !== 'approved') {
    refuse('matrix_review_rejected', 'The orchestration review rejected this matrix change');
  }
  if (acceptance.proposalDigest !== normalized.digest ||
      acceptance.service !== normalized.service ||
      acceptance.surface !== normalized.surface) {
    refuse('matrix_review_binding_mismatch', 'The review belongs to another matrix proposal');
  }
  if (matrixDigest(matrix) !== normalized.baseDigest) {
    refuse('matrix_base_stale', 'The release matrix changed after this proposal was built');
  }
  if (!isPlainObject(matrix) || !isPlainObject(matrix.surfaces)) {
    refuse('invalid_release_matrix', 'A release matrix has a schema and surfaces');
  }
  const isPublic = normalized.after.access === 'public';
  const approval = normalizeOwnerReleaseApproval(ownerReleaseApproval, normalized.digest);
  if (isPublic && approval === null) {
    refuse('owner_release_approval_missing',
      'Public access requires a separate, explicit owner release approval bound to this proposal');
  }
  if (!isPublic && approval !== null) {
    refuse('unexpected_owner_release_approval',
      'Only a public promotion records an owner release approval');
  }
  const next = structuredClone(matrix);
  const existing = Object.hasOwn(next.surfaces, normalized.surface)
    ? next.surfaces[normalized.surface]
    : null;
  const evidence = [...(existing?.evidence ?? []), ...acceptance.publicEvidence]
    .filter((url, index, list) => list.indexOf(url) === index);
  const surface = {
    label: normalized.label,
    implementation: normalized.after.implementation,
    access: normalized.after.access,
    verification: normalized.after.verification,
    evidence,
    blockers: normalized.blockers.length > 0
      ? [...normalized.blockers]
      : [...(existing?.blockers ?? [])]
  };
  if (isPublic) {
    surface.releaseApproval = {
      status: 'approved',
      evidence: approval.evidence
    };
  }
  next.surfaces[normalized.surface] = surface;

  const errors = validateDistributionMatrix(next);
  if (errors.length > 0) {
    refuse('matrix_proposal_invalid',
      'The resulting release matrix would fail the distribution gate',
      { errors });
  }

  return deepFreeze({
    v: RELEASE_VERSION,
    kind: 'launch-and-own-release-matrix-application',
    service: normalized.service,
    surface: normalized.surface,
    proposalDigest: normalized.digest,
    applied: true,
    wrote: false,
    patch: Object.freeze({
      surface: normalized.surface,
      before: normalized.before,
      after: Object.freeze({
        implementation: normalized.after.implementation,
        access: normalized.after.access,
        verification: normalized.after.verification,
        evidence: Object.freeze([...evidence]),
        blockers: Object.freeze([...surface.blockers])
      })
    }),
    matrix: next,
    verification: Object.freeze({ valid: true, errors: Object.freeze([]) })
  });
}

export function formatMatrixPatch(application) {
  const lines = [];
  lines.push('# Release-matrix proposal — ' + application.surface);
  lines.push('');
  lines.push('Service: `' + application.service + '` · proposal `' +
    application.proposalDigest.slice(0, 12) + '…`');
  lines.push('');
  lines.push('| Field | Before | After |');
  lines.push('| --- | --- | --- |');
  const before = application.patch.before ?? {
    implementation: '—', access: '—', verification: '—'
  };
  for (const field of ['implementation', 'access', 'verification']) {
    lines.push('| ' + field + ' | ' + before[field] + ' | ' + application.patch.after[field] + ' |');
  }
  lines.push('');
  lines.push('Applied in memory only: `wrote = false`. Orchestration review evidence: ' +
    application.patch.after.evidence.join(', ') + '.');
  lines.push('');
  return lines.join('\n');
}
