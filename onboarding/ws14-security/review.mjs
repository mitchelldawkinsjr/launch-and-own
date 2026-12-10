// WS14 — independent review record.
//
// The review is the artifact that says what was tested, with what evidence, and
// whether that is enough to certify the security/resilience requirement. It is
// deliberately strict:
//
//   - every milestone category must be covered by executed probes;
//   - a pass or fail must carry at least one structured observation;
//   - evidence may name a code, phase, count or check, never a value the owner
//     typed, a credential, an email, a provider URL or an opaque identifier;
//   - a category with too few passing probes is `blocked`, not "mostly fine";
//   - the independence scan must be complete and passing.
//
// The record is a review, not a release. WS15 still owns consented pilots and
// the release matrix still governs availability.

import {
  CATEGORY_BY_ID,
  DISCLOSURE,
  EVIDENCE_KINDS,
  REQUIRED_CATEGORY_IDS,
  RESULTS,
  SECURITY_QA_VERSION,
  SECURITY_REVIEW_KIND,
  STATUS_VALUE,
  CODE_VALUE,
  NAME_VALUE,
  PROBE_ID,
  THREAT_CATEGORIES,
  categoryFor
} from './criteria.mjs';
import { assertIndependenceScan } from './independence.mjs';

export class SecurityReviewError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'SecurityReviewError';
    this.code = code;
    this.details = details;
  }
}

export function isSecurityReviewError(error) {
  return Boolean(error) && error.name === 'SecurityReviewError' &&
    typeof error.code === 'string';
}

const refuse = (code, message, details) => {
  throw new SecurityReviewError(code, message, details ?? null);
};

const PROBE_KEYS = Object.freeze(['id', 'category', 'requirement', 'status', 'evidence']);
const PROBE_OPTIONAL_KEYS = Object.freeze(['note']);

const SECRET_PATTERNS = Object.freeze([
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._-]+/i,
  /\bgh[pousr]_[A-Za-z0-9]{8,}/,
  /\bgithub_pat_[A-Za-z0-9_]{8,}/,
  /\bsk_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /\bhttps?:\/\//i,
  /\b[a-f0-9]{40,}\b/i,
  /\b[A-Za-z0-9+/=]{48,}\b/,
  /\b(?:password|passphrase|client[_-]?secret|refresh[_-]?token|access[_-]?token)\b\s*[:=]/i
]);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value, required, optional = []) {
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return keys.every(key => allowed.has(key)) &&
    required.every(key => Object.hasOwn(value, key));
}

/**
 * Refuse any string that carries a credential shape, an email address, a
 * provider URL or an opaque blob. Applied to every review and every report.
 */
export function assertRedacted(value, path = '$') {
  if (typeof value === 'string') {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(value)) {
        refuse('review_not_redacted',
          'Review text at ' + path + ' carries a credential, contact, URL or opaque identifier shape');
      }
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertRedacted(item, path + '[' + index + ']'));
    return value;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      assertRedacted(key, path + '.<key>');
      assertRedacted(child, path + '.' + key);
    }
    return value;
  }
  refuse('review_not_redacted', 'Review values must be plain data at ' + path);
}

export function validateEvidence(entry, index = 0) {
  const at = '$evidence[' + index + ']';
  if (!isPlainObject(entry) || typeof entry.kind !== 'string' || !EVIDENCE_KINDS.includes(entry.kind)) {
    refuse('invalid_evidence', 'Evidence at ' + at + ' needs a known kind');
  }
  if (entry.kind === 'refusal') {
    if (!exactKeys(entry, ['kind', 'code', 'at']) ||
        typeof entry.code !== 'string' || !CODE_VALUE.test(entry.code) ||
        typeof entry.at !== 'string' || !NAME_VALUE.test(entry.at)) {
      refuse('invalid_evidence', 'A refusal at ' + at + ' needs a code and a short action label');
    }
    return Object.freeze({ kind: 'refusal', code: entry.code, at: entry.at });
  }
  if (entry.kind === 'status') {
    if (!exactKeys(entry, ['kind', 'name', 'value']) ||
        typeof entry.name !== 'string' || !NAME_VALUE.test(entry.name) ||
        typeof entry.value !== 'string' || !STATUS_VALUE.test(entry.value)) {
      refuse('invalid_evidence', 'A status at ' + at + ' needs a name and a short value');
    }
    return Object.freeze({ kind: 'status', name: entry.name, value: entry.value });
  }
  if (entry.kind === 'count') {
    if (!exactKeys(entry, ['kind', 'name', 'value']) ||
        typeof entry.name !== 'string' || !NAME_VALUE.test(entry.name) ||
        !Number.isSafeInteger(entry.value) || entry.value < 0) {
      refuse('invalid_evidence', 'A count at ' + at + ' needs a name and a non-negative integer');
    }
    return Object.freeze({ kind: 'count', name: entry.name, value: entry.value });
  }
  if (entry.kind === 'check') {
    if (!exactKeys(entry, ['kind', 'name', 'ok']) ||
        typeof entry.name !== 'string' || !NAME_VALUE.test(entry.name) ||
        typeof entry.ok !== 'boolean') {
      refuse('invalid_evidence', 'A check at ' + at + ' needs a name and a boolean');
    }
    return Object.freeze({ kind: 'check', name: entry.name, ok: entry.ok });
  }
  if (!exactKeys(entry, ['kind', 'text']) ||
      typeof entry.text !== 'string' || entry.text.length < 1 || entry.text.length > 200) {
    refuse('invalid_evidence', 'A note at ' + at + ' needs 1-200 characters');
  }
  return Object.freeze({ kind: 'note', text: entry.text });
}

export function validateProbeResult(result) {
  if (!isPlainObject(result)) refuse('invalid_probe', 'A probe result must be an object');
  if (!exactKeys(result, PROBE_KEYS, PROBE_OPTIONAL_KEYS)) {
    refuse('invalid_probe', 'A probe result has unexpected or missing fields',
      { expected: [...PROBE_KEYS, ...PROBE_OPTIONAL_KEYS], actual: Object.keys(result) });
  }
  if (typeof result.id !== 'string' || !PROBE_ID.test(result.id)) {
    refuse('invalid_probe', 'A probe id looks like "<area>.<case>"');
  }
  if (typeof result.category !== 'string' || !CATEGORY_BY_ID[result.category]) {
    refuse('invalid_probe', 'Probe ' + result.id + ' names an unknown category');
  }
  if (typeof result.requirement !== 'string' || result.requirement.length < 10 ||
      result.requirement.length > 300) {
    refuse('invalid_probe', 'Probe ' + result.id + ' needs a short requirement statement');
  }
  if (!RESULTS.includes(result.status)) {
    refuse('invalid_probe', 'Probe ' + result.id + ' has an unknown status');
  }
  if (!Array.isArray(result.evidence) || result.evidence.length === 0) {
    refuse('invalid_probe', 'Probe ' + result.id + ' carries no evidence; an empty result cannot pass');
  }
  const evidence = result.evidence.map(validateEvidence);
  // A passing probe must show an outcome (a refusal, a status or a check), not
  // only prose.
  if (result.status === 'pass' &&
      !evidence.some(item => item.kind === 'refusal' || item.kind === 'status' || item.kind === 'check')) {
    refuse('invalid_probe', 'Probe ' + result.id + ' passes without an observed outcome');
  }
  const normalized = {
    id: result.id,
    category: result.category,
    requirement: result.requirement,
    status: result.status,
    evidence: Object.freeze(evidence),
    ...(Object.hasOwn(result, 'note') ? { note: result.note } : {})
  };
  if (normalized.note !== undefined) {
    if (typeof normalized.note !== 'string' || normalized.note.length > 300) {
      refuse('invalid_probe', 'Probe ' + result.id + ' has an invalid note');
    }
  }
  assertRedacted(normalized, '$probe.' + result.id);
  return Object.freeze(normalized);
}

function categorySummary(categoryId, probes) {
  const category = CATEGORY_BY_ID[categoryId];
  const inCategory = probes.filter(probe => probe.category === categoryId);
  const passed = inCategory.filter(probe => probe.status === 'pass');
  const failed = inCategory.filter(probe => probe.status === 'fail');
  const blocked = inCategory.filter(probe => probe.status === 'blocked');
  const enough = passed.length >= category.minimumProbes;
  const status = failed.length > 0 || !enough
    ? (failed.length > 0 ? 'failed' : 'insufficient')
    : (blocked.length > 0 ? 'blocked' : 'pass');
  return Object.freeze({
    id: categoryId,
    label: category.label,
    requirement: category.requirement,
    minimumProbes: category.minimumProbes,
    probes: inCategory.length,
    passed: passed.length,
    failed: failed.length,
    blocked: blocked.length,
    status
  });
}

/**
 * Build the independent review record from executed probe results and the
 * independence scan. Throws `SecurityReviewError` on malformed or leaking
 * input; returns a record whose `verdict` is `passed`, `failed` or `blocked`.
 */
export function buildSecurityReview({ probes = [], independence, generatedAt } = {}) {
  if (!Array.isArray(probes)) refuse('invalid_review', 'A review needs an array of probe results');
  const scan = assertIndependenceScan(independence);
  const validated = probes.map(validateProbeResult);
  const ids = new Set();
  for (const probe of validated) {
    if (ids.has(probe.id)) refuse('duplicate_probe', 'Probe ' + probe.id + ' ran twice');
    ids.add(probe.id);
  }

  const categories = THREAT_CATEGORIES.map(category => categorySummary(category.id, validated));
  const findings = [];

  for (const probe of validated) {
    if (probe.status === 'fail') {
      findings.push(Object.freeze({
        code: 'probe_failed',
        category: probe.category,
        probe: probe.id,
        detail: probe.requirement
      }));
    } else if (probe.status === 'blocked') {
      findings.push(Object.freeze({
        code: 'probe_blocked',
        category: probe.category,
        probe: probe.id,
        detail: probe.note ?? probe.requirement
      }));
    }
  }
  for (const category of categories) {
    if (category.probes === 0) {
      findings.push(Object.freeze({
        code: 'category_uncovered',
        category: category.id,
        probe: null,
        detail: category.requirement
      }));
    } else if (category.passed < category.minimumProbes) {
      findings.push(Object.freeze({
        code: 'category_underpowered',
        category: category.id,
        probe: null,
        detail: 'needs ' + category.minimumProbes + ' passing probes, has ' + category.passed
      }));
    }
  }
  // The verdict follows the checks themselves, not a cached problems array: a
  // scan record whose checks are failing is failing even if `problems` is empty.
  const independenceFindings = (scan.checks ?? [])
    .filter(item => item.ok === false)
    .map(item => Object.freeze({
      code: 'independence_check_failed',
      category: 'independent_review',
      probe: null,
      detail: item.id + ': ' + item.detail
    }));
  findings.push(...independenceFindings);
  const scanClaimsOk = scan.ok === true;
  if (scanClaimsOk !== (independenceFindings.length === 0)) {
    findings.push(Object.freeze({
      code: 'independence_scan_inconsistent',
      category: 'independent_review',
      probe: null,
      detail: scanClaimsOk
        ? 'scan.ok is true but ' + independenceFindings.length + ' check(s) failed'
        : 'scan.ok is false but every check reports ok'
    }));
  }

  const failed = findings.some(finding => finding.code === 'probe_failed' ||
    finding.code === 'independence_check_failed' ||
    finding.code === 'independence_scan_inconsistent');
  const blocked = findings.some(finding => finding.code !== 'probe_failed' &&
    finding.code !== 'independence_check_failed' &&
    finding.code !== 'independence_scan_inconsistent');
  const verdict = failed ? 'failed' : (blocked ? 'blocked' : 'passed');

  const review = {
    v: SECURITY_QA_VERSION,
    kind: SECURITY_REVIEW_KIND,
    generatedAt: generatedAt ?? new Date().toISOString(),
    verdict,
    counts: Object.freeze({
      categories: REQUIRED_CATEGORY_IDS.length,
      covered: categories.filter(category => category.probes > 0).length,
      probes: validated.length,
      passed: validated.filter(probe => probe.status === 'pass').length,
      failed: validated.filter(probe => probe.status === 'fail').length,
      blocked: validated.filter(probe => probe.status === 'blocked').length
    }),
    categories: Object.freeze(categories),
    probes: Object.freeze(validated),
    independence: scan,
    findings: Object.freeze(findings),
    disclosure: DISCLOSURE
  };
  assertRedacted(review, '$review');
  return deepFreeze(review);
}

function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item, seen);
  return value;
}

export function assertReviewPassed(review) {
  if (!review || review.kind !== SECURITY_REVIEW_KIND) {
    refuse('invalid_review', 'A security review record is required');
  }
  assertRedacted(review);
  if (review.verdict !== 'passed') {
    refuse('review_not_passed',
      'The security review verdict is ' + review.verdict,
      { findings: review.findings });
  }
  return true;
}

export function probeResult({ id, category, requirement, status, evidence, note }) {
  return validateProbeResult({
    id,
    category,
    requirement,
    status,
    evidence,
    ...(note ? { note } : {})
  });
}

export { categoryFor };
