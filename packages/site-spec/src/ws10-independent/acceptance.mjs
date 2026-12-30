// WS10 integration proof and owner acceptance gate (M2 hub #313, work thread #336).
//
// Pure ESM. An automated proof binds the review report and required check
// evidence to an exact 40-hex commit; the proof digest is SHA-256 over the
// canonical proof JSON. A separate owner acceptance record must approve that
// exact commit and proof digest. Verification accepts no callback, writes
// nothing and refuses stale or substituted commits, proofs, artifacts,
// non-approved decisions and failed checks.

import { canonicalJson, sha256Hex } from '../../../../src/ws2-define/index.mjs';
import {
  validateNoSecrets,
  validateSafeText
} from '../../../../src/ws3-define/index.mjs';
import {
  WS10_ACCEPTANCE_NOTICE,
  WS10_HUB_ISSUE,
  WS10_OWNER_ACCEPTANCE_CONTRACT,
  WS10_OWNER_ACCEPTANCE_SCHEMA,
  WS10_OWNER_ACCEPTANCE_VERSION,
  WS10_PROOF_NOTICE,
  WS10_PROOF_SCHEMA,
  WS10_PROOF_VERSION,
  WS10_REPOSITORY,
  WS10_REQUIRED_CHECK_IDS,
  WS10_REVIEW_AREAS,
  WS10_REVIEW_REPORT_SCHEMA,
  WS10_REVIEW_REPORT_VERSION,
  WS10_WORK_THREAD
} from './contract.mjs';

const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const PROOF_FIELDS = Object.freeze([
  'schema',
  'version',
  'notice',
  'status',
  'repository',
  'hubIssue',
  'workThread',
  'commit',
  'review',
  'proofDigest'
]);
const REQUIRED_SECTIONS = Object.freeze([
  'm0Contract',
  'architecture',
  'licenses',
  'dependenciesAndSecurity',
  'assets',
  'proofSites',
  'checkEvidence'
]);
const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export class Ws10ProofError extends Error {
  constructor(code, message, errors = []) {
    super(message);
    this.name = 'Ws10ProofError';
    this.code = code;
    this.errors = Object.freeze([...errors]);
  }
}

export function computeProofDigest(proof) {
  if (!isPlainObject(proof)) throw new TypeError('Proof must be an object to compute digest');
  const { proofDigest: ignored, ...withoutDigest } = proof;
  return sha256Hex(canonicalJson(withoutDigest));
}

export function buildIntegrationProof({ commit, report } = {}) {
  if (typeof commit !== 'string' || !HEX40.test(commit)) {
    throw new Ws10ProofError('invalid_commit', 'Integration proof requires a 40-hex lowercase commit', [
      error('invalid_commit', 'commit', 'Commit must be 40 lowercase hex characters')
    ]);
  }
  if (!isPlainObject(report) || report.schema !== WS10_REVIEW_REPORT_SCHEMA || report.version !== WS10_REVIEW_REPORT_VERSION) {
    throw new Ws10ProofError('invalid_review_report', 'Integration proof requires a valid WS10 review report', [
      error('invalid_review_report', 'review', 'Review report is missing or has the wrong schema/version')
    ]);
  }
  if (report.ok !== true) {
    throw new Ws10ProofError('review_not_ok', 'Integration proof cannot be built from a failed review report', [
      error('review_not_ok', 'review.ok', 'Review report must be ok before building a proof')
    ]);
  }
  const checkSection = report.sections?.checkEvidence;
  if (!isPlainObject(checkSection) || checkSection.ok !== true || checkSection.status !== 'checks-passed' ||
    checkSection.summary?.requiredPresent !== WS10_REQUIRED_CHECK_IDS.length ||
    checkSection.summary?.failed !== 0) {
    throw new Ws10ProofError('check_evidence_incomplete', 'Integration proof requires passing evidence for every required check', [
      error('check_evidence_incomplete', 'review.sections.checkEvidence', 'Required check evidence is missing, failed or incomplete')
    ]);
  }
  for (const sectionName of REQUIRED_SECTIONS) {
    if (report.sections?.[sectionName]?.ok !== true) {
      throw new Ws10ProofError('review_section_failed', 'Review section is not ok: ' + sectionName, [
        error('review_section_failed', 'review.sections.' + sectionName, 'Review section is not ok')
      ]);
    }
  }
  const secrets = validateNoSecrets(report, { path: 'review' });
  if (!secrets.ok) {
    throw new Ws10ProofError('review_contains_secrets', 'Review report contains secret-like material', secrets.errors);
  }
  const proofWithoutDigest = {
    schema: WS10_PROOF_SCHEMA,
    version: WS10_PROOF_VERSION,
    notice: WS10_PROOF_NOTICE,
    status: 'pending-owner-acceptance',
    repository: WS10_REPOSITORY,
    hubIssue: WS10_HUB_ISSUE,
    workThread: WS10_WORK_THREAD,
    commit,
    review: report
  };
  const proof = {
    ...proofWithoutDigest,
    proofDigest: sha256Hex(canonicalJson(proofWithoutDigest))
  };
  const check = validateIntegrationProof(proof, { expectedCommit: commit });
  if (!check.ok) {
    throw new Ws10ProofError('invalid_integration_proof', 'Built proof failed validation', check.errors);
  }
  return Object.freeze(proof);
}

function validateReviewShape(review, push, commit) {
  if (!isPlainObject(review)) {
    push('invalid_review_report', 'review', 'Review report must be an object');
    return;
  }
  if (review.commit !== commit || review.sections?.checkEvidence?.commit !== commit) {
    push('review_commit_mismatch', 'review.commit', 'Review and checks must match the proof commit');
  }
  if (review.schema !== WS10_REVIEW_REPORT_SCHEMA || review.version !== WS10_REVIEW_REPORT_VERSION) {
    push('invalid_review_report', 'review', 'Review report schema/version mismatch');
  }
  if (review.ok !== true) push('review_not_ok', 'review.ok', 'Review report must be ok');
  if (JSON.stringify(review.areas) !== JSON.stringify(WS10_REVIEW_AREAS)) {
    push('review_areas_mismatch', 'review.areas', 'Review report must cover the reviewed areas');
  }
  if (!isPlainObject(review.sections)) {
    push('missing_review_sections', 'review.sections', 'Review report sections are missing');
    return;
  }
  for (const sectionName of REQUIRED_SECTIONS) {
    if (review.sections[sectionName]?.ok !== true) {
      push('review_section_failed', 'review.sections.' + sectionName, 'Review section is not ok: ' + sectionName);
    }
  }
  const checkSection = review.sections.checkEvidence;
  if (!isPlainObject(checkSection) || checkSection.status !== 'checks-passed' ||
    checkSection.summary?.requiredPresent !== WS10_REQUIRED_CHECK_IDS.length ||
    checkSection.summary?.failed !== 0 || !Array.isArray(checkSection.checks)) {
    push('check_evidence_incomplete', 'review.sections.checkEvidence', 'Required check evidence is incomplete or failed');
  } else {
    const byId = new Map(checkSection.checks.map(entry => [entry?.id, entry]));
    for (const id of WS10_REQUIRED_CHECK_IDS) {
      if (!byId.has(id) || byId.get(id)?.ok !== true) {
        push('required_check_missing', 'review.sections.checkEvidence', 'Required check is missing or not ok: ' + id);
      }
    }
  }
  const proofSites = review.sections.proofSites;
  if (proofSites?.ok === true) {
    for (const proofId of ['nonprofit', 'home-services']) {
      if (proofSites.proofs?.[proofId]?.ok !== true) {
        push('proof_site_not_ok', 'review.sections.proofSites.proofs.' + proofId, 'Proof site review is not ok');
      }
    }
    if (proofSites.browserEvidence?.ok !== true || proofSites.browserEvidence?.passed !== 15 || proofSites.browserEvidence?.failed !== 0) {
      push('browser_evidence_not_ok', 'review.sections.proofSites.browserEvidence', 'Browser evidence review is not ok');
    }
  }
}

export function validateIntegrationProof(proof, { expectedCommit = null, expectedProofDigest = null } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!isPlainObject(proof)) {
    return Object.freeze({
      ok: false,
      status: 'refused',
      commit: null,
      proofDigest: null,
      computedDigest: null,
      errors: Object.freeze([error('invalid_integration_proof', '', 'Integration proof must be an object')])
    });
  }
  for (const key of Object.keys(proof)) {
    if (!PROOF_FIELDS.includes(key)) push('unknown_proof_field', key, 'Unknown integration proof field: ' + key);
  }
  for (const key of PROOF_FIELDS) {
    if (!Object.hasOwn(proof, key)) push('missing_proof_field', key, 'Integration proof is missing field: ' + key);
  }
  if (proof.schema !== undefined && proof.schema !== WS10_PROOF_SCHEMA) {
    push('invalid_proof_schema', 'schema', 'Proof schema must be ' + WS10_PROOF_SCHEMA);
  }
  if (proof.version !== undefined && proof.version !== WS10_PROOF_VERSION) {
    push('invalid_proof_version', 'version', 'Proof version must be ' + WS10_PROOF_VERSION);
  }
  if (proof.notice !== undefined && proof.notice !== WS10_PROOF_NOTICE) {
    push('invalid_proof_notice', 'notice', 'Proof notice must state that this is not owner acceptance');
  }
  if (proof.status !== undefined && proof.status !== 'pending-owner-acceptance') {
    push('invalid_proof_status', 'status', 'Automated proof must stay pending-owner-acceptance');
  }
  if (proof.repository !== undefined && proof.repository !== WS10_REPOSITORY) {
    push('invalid_proof_repository', 'repository', 'Proof repository mismatch');
  }
  if (proof.hubIssue !== undefined && proof.hubIssue !== WS10_HUB_ISSUE) {
    push('invalid_proof_hub', 'hubIssue', 'Proof hub issue mismatch');
  }
  if (proof.workThread !== undefined && proof.workThread !== WS10_WORK_THREAD) {
    push('invalid_proof_thread', 'workThread', 'Proof work thread mismatch');
  }
  if (proof.commit !== undefined) {
    if (typeof proof.commit !== 'string' || !HEX40.test(proof.commit)) {
      push('invalid_proof_commit', 'commit', 'Proof commit must be 40 lowercase hex characters');
    } else if (typeof expectedCommit === 'string' && proof.commit !== expectedCommit) {
      push('stale_or_substituted_commit', 'commit', 'Proof commit does not match the expected exact commit');
    }
  }
  if (proof.review !== undefined) validateReviewShape(proof.review, push, proof.commit);
  let computedDigest = null;
  if (proof.proofDigest !== undefined) {
    if (typeof proof.proofDigest !== 'string' || !HEX64.test(proof.proofDigest)) {
      push('invalid_proof_digest', 'proofDigest', 'Proof digest must be 64 lowercase hex characters');
    } else if (!Object.values(proof).some(value => typeof value === 'function')) {
      try {
        computedDigest = computeProofDigest(proof);
        if (computedDigest !== proof.proofDigest) {
          push('stale_or_substituted_proof_digest', 'proofDigest', 'Proof digest does not match the canonical proof bytes');
        }
        if (typeof expectedProofDigest === 'string' && proof.proofDigest !== expectedProofDigest) {
          push('stale_or_substituted_proof_digest', 'proofDigest', 'Proof digest does not match the expected reviewed proof');
        }
      } catch {
        push('invalid_proof_digest', 'proofDigest', 'Proof digest could not be computed');
      }
    }
  }
  for (const finding of validateNoSecrets(proof, { path: 'proof' }).errors) {
    push(finding.code || 'secret_detected', finding.path || 'proof', finding.message || 'Secret detected in proof');
  }
  return Object.freeze({
    ok: errors.length === 0,
    status: errors.length === 0 ? 'proof-verified' : 'refused',
    commit: typeof proof.commit === 'string' ? proof.commit : null,
    proofDigest: typeof proof.proofDigest === 'string' ? proof.proofDigest : null,
    computedDigest,
    errors: Object.freeze(errors)
  });
}

export function buildOwnerAcceptanceRequirements(proof) {
  const validation = validateIntegrationProof(proof);
  return Object.freeze({
    required: true,
    status: validation.ok ? 'pending-owner-acceptance' : 'proof-invalid',
    schema: WS10_OWNER_ACCEPTANCE_SCHEMA,
    version: WS10_OWNER_ACCEPTANCE_VERSION,
    notice: WS10_ACCEPTANCE_NOTICE,
    commit: validation.commit,
    proofDigest: validation.proofDigest,
    requiredRecordFields: WS10_OWNER_ACCEPTANCE_CONTRACT.requiredRecordFields,
    decisions: WS10_OWNER_ACCEPTANCE_CONTRACT.decisions,
    errors: validation.errors,
    note: 'Only the repository owner may record an approved acceptance for this exact commit and proof digest.'
  });
}

export function verifyOwnerAcceptance(record, { proof, expectedCommit = null, expectedProofDigest = null } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  let proofValidation;
  if (proof !== undefined) {
    proofValidation = validateIntegrationProof(proof, { expectedCommit, expectedProofDigest });
    for (const entry of proofValidation.errors) push(entry.code, 'proof.' + entry.path, entry.message);
  } else {
    proofValidation = Object.freeze({
      ok: false,
      status: 'refused',
      errors: Object.freeze([error('missing_proof', 'proof', 'Integration proof is required for owner acceptance verification')])
    });
    push('missing_proof', 'proof', 'Integration proof is required for owner acceptance verification');
  }
  if (!isPlainObject(record)) {
    push('invalid_owner_acceptance', '', 'Owner acceptance record must be an object');
  } else {
    const contract = WS10_OWNER_ACCEPTANCE_CONTRACT;
    for (const key of Object.keys(record)) {
      if (!contract.requiredRecordFields.includes(key)) push('unknown_acceptance_field', key, 'Unknown owner acceptance field: ' + key);
    }
    for (const key of contract.requiredRecordFields) {
      if (!Object.hasOwn(record, key)) push('missing_acceptance_field', key, 'Owner acceptance is missing field: ' + key);
    }
    for (const [field, maxChars] of [['reviewer', 120], ['role', 120], ['notes', 1000]]) {
      if (record[field] === undefined) continue;
      if (typeof record[field] !== 'string') {
        push('invalid_acceptance_text', field, field + ' must be a string');
        continue;
      }
      const checked = validateSafeText(record[field], {
        path: field,
        allowEmpty: false,
        minChars: 1,
        maxChars
      });
      for (const entry of checked.errors) errors.push(entry);
    }
    if (record.schema !== undefined && record.schema !== WS10_OWNER_ACCEPTANCE_SCHEMA) {
      push('invalid_acceptance_schema', 'schema', 'Owner acceptance schema must be ' + WS10_OWNER_ACCEPTANCE_SCHEMA);
    }
    if (record.version !== undefined && record.version !== WS10_OWNER_ACCEPTANCE_VERSION) {
      push('invalid_acceptance_version', 'version', 'Owner acceptance version must be ' + WS10_OWNER_ACCEPTANCE_VERSION);
    }
    if (record.notice !== undefined && record.notice !== WS10_ACCEPTANCE_NOTICE) {
      push('invalid_acceptance_notice', 'notice', 'Owner acceptance notice must stay the reviewed notice');
    }
    if (record.recordedAt !== undefined &&
      (typeof record.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.recordedAt))) {
      push('invalid_acceptance_date', 'recordedAt', 'Owner acceptance date must be YYYY-MM-DD');
    }
    if (record.decision !== undefined) {
      if (!contract.decisions.includes(record.decision)) {
        push('invalid_acceptance_decision', 'decision', 'Unsupported owner acceptance decision');
      } else if (record.decision !== 'approved') {
        push('owner_not_approved', 'decision', 'Owner decision is not approved: ' + record.decision);
      }
    }
    if (record.commit !== undefined) {
      if (typeof record.commit !== 'string' || !HEX40.test(record.commit)) {
        push('invalid_acceptance_commit', 'commit', 'Owner acceptance commit must be 40 lowercase hex characters');
      } else {
        if (typeof proof?.commit === 'string' && record.commit !== proof.commit) {
          push('commit_mismatch', 'commit', 'Owner acceptance commit does not match the reviewed proof commit');
        }
        if (typeof expectedCommit === 'string' && record.commit !== expectedCommit) {
          push('stale_or_substituted_commit', 'commit', 'Owner acceptance commit does not match the expected exact commit');
        }
      }
    }
    if (record.proofDigest !== undefined) {
      if (typeof record.proofDigest !== 'string' || !HEX64.test(record.proofDigest)) {
        push('invalid_acceptance_proof_digest', 'proofDigest', 'Owner acceptance proofDigest must be 64 lowercase hex characters');
      } else {
        if (typeof proof?.proofDigest === 'string' && record.proofDigest !== proof.proofDigest) {
          push('stale_or_substituted_proof_digest', 'proofDigest', 'Owner acceptance proofDigest does not match the reviewed proof');
        }
        if (typeof expectedProofDigest === 'string' && record.proofDigest !== expectedProofDigest) {
          push('stale_or_substituted_proof_digest', 'proofDigest', 'Owner acceptance proofDigest does not match the expected reviewed proof');
        }
      }
    }
    for (const finding of validateNoSecrets(record, { path: 'ownerAcceptance' }).errors) {
      push(finding.code || 'secret_detected', finding.path || 'ownerAcceptance', finding.message || 'Secret detected in owner acceptance');
    }
  }
  const ok = errors.length === 0 && proofValidation.ok;
  return Object.freeze({
    ok,
    status: ok ? 'owner-accepted' : 'refused',
    commit: typeof proof?.commit === 'string' ? proof.commit : null,
    proofDigest: typeof proof?.proofDigest === 'string' ? proof.proofDigest : null,
    errors: Object.freeze(errors)
  });
}
