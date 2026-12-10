// WS15 — redaction for pilot, review, proposal and report records.
//
// A release artefact is shared and stored, so it must never carry what a pilot
// participant typed: a credential, an email address, a phone number, a bare
// domain, a provider URL, a copied identifier or an arbitrary blob. Every
// record is checked at build time and again before it is rendered.
//
// Deliberate binding digests (`pilotDigest`, `baseDigest`, …) are 64 lowercase
// hex characters and are allowed only under a key whose name ends in `digest`:
// they bind a review to an exact record without carrying the record's content.

import { refuse } from './errors.mjs';
import {
  isPlainObject,
  exactKeys
} from './guards.mjs';
import {
  PILOT_EVIDENCE_KINDS
} from './criteria.mjs';

// 32-hex Cloudflare account/zone ids and UUID D1 database ids are the shapes a
// support note most often copies. A long token can be alphanumeric with `_` or
// `-`; the generic base64 rule alone misses those.
const ALWAYS_PATTERNS = Object.freeze([
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._-]+/i,
  /\bgh[pousr]_[A-Za-z0-9]{8,}/,
  /\bgithub_pat_[A-Za-z0-9_]{8,}/,
  /\bsk_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /\bhttps?:\/\//i,
  /\b(?:password|passphrase|client[_-]?secret|refresh[_-]?token|access[_-]?token)\b\s*[:=]/i,
  /\b[a-f0-9]{32}\b/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  /\b[A-Za-z0-9_-]{40,}\b/,
  // A bare customer domain is a contact detail too. The registry is deliberately
  // short so ordinary file extensions and prose do not trip it.
  /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|io|dev|cloud|app|co|us|uk|xyz|site|online|store|ai|me|info|biz|shop|blog|page|website)\b/i,
  // Phone shapes: a leading plus, a US 3-3-4 form, or ten to fifteen unbroken
  // digits. ISO timestamps keep their separators, so they do not match.
  /\+\d{6,15}\b/,
  /\+\d{1,3}[\s.-]\d{2,4}[\s.-]\d{3,4}[\s.-]\d{3,4}\b/,
  /\b\(\d{3}\)\s*\d{3}[-\s.]\d{4}\b/,
  /\b\d{3}[-.]\d{3}[-.]\d{4}\b/,
  /\b\d{3}\s\d{3}\s\d{4}\b/,
  /\b\d{10,15}\b/
]);

const OPAQUE_PATTERNS = Object.freeze([
  /\b[a-f0-9]{40,}\b/i,
  /\b[A-Za-z0-9+/=]{48,}\b/
]);

const DIGEST_KEY = /digest$/i;
const DIGEST_VALUE = /^[a-f0-9]{64}$/;

function checkString(text, path, digestField) {
  // The only exemption is a deliberate, exact 64-hex binding digest under a
  // `…digest` key. Anything else in that field is still checked.
  if (digestField && DIGEST_VALUE.test(text)) return;
  for (const pattern of ALWAYS_PATTERNS) {
    if (pattern.test(text)) {
      refuse('record_not_redacted',
        'Release text at ' + path +
        ' carries a credential, contact, phone number, bare domain, URL or opaque identifier shape');
    }
  }
  for (const pattern of OPAQUE_PATTERNS) {
    if (pattern.test(text)) {
      refuse('record_not_redacted',
        'Release text at ' + path + ' carries an opaque identifier shape');
    }
  }
}

/**
 * Refuse any string that carries a credential, email, provider URL or opaque
 * blob. Digests are allowed only under an explicit `…digest` key.
 */
export function assertRedacted(value, path = '$', key = '') {
  if (typeof value === 'string') {
    checkString(value, path, DIGEST_KEY.test(key));
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertRedacted(item, path + '[' + index + ']', key));
    return value;
  }
  if (isPlainObject(value)) {
    for (const [childKey, child] of Object.entries(value)) {
      assertRedacted(childKey, path + '.<key>', '');
      assertRedacted(child, path + '.' + childKey, childKey);
    }
    return value;
  }
  refuse('record_not_redacted', 'Release values must be plain data at ' + path);
}

const STATUS_VALUE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i;
const CODE_VALUE = /^[a-z0-9][a-z0-9_]{1,63}$/;
const NAME_VALUE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

export function validateEvidence(entry, index = 0) {
  const at = '$evidence[' + index + ']';
  if (!isPlainObject(entry) || typeof entry.kind !== 'string' ||
      !PILOT_EVIDENCE_KINDS.includes(entry.kind)) {
    refuse('invalid_evidence', 'Evidence at ' + at + ' needs a known kind');
  }
  if (entry.kind === 'refusal') {
    if (!exactKeys(entry, ['kind', 'code', 'at']) ||
        typeof entry.code !== 'string' || !CODE_VALUE.test(entry.code) ||
        typeof entry.at !== 'string' || !NAME_VALUE.test(entry.at)) {
      refuse('invalid_evidence', 'A refusal at ' + at + ' needs a code and a short action label');
    }
    const normalized = Object.freeze({ kind: 'refusal', code: entry.code, at: entry.at });
    assertRedacted(normalized, at);
    return normalized;
  }
  if (entry.kind === 'status') {
    if (!exactKeys(entry, ['kind', 'name', 'value']) ||
        typeof entry.name !== 'string' || !NAME_VALUE.test(entry.name) ||
        typeof entry.value !== 'string' || !STATUS_VALUE.test(entry.value)) {
      refuse('invalid_evidence', 'A status at ' + at + ' needs a name and a short value');
    }
    const normalized = Object.freeze({ kind: 'status', name: entry.name, value: entry.value });
    assertRedacted(normalized, at);
    return normalized;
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
  const normalized = Object.freeze({ kind: 'note', text: entry.text });
  assertRedacted(normalized, at);
  return normalized;
}

// Public evidence for a release-matrix proposal is the one place a URL is
// expected: the distribution gate only accepts public product-repo issue or PR
// links. The orchestration reviewer supplies them; WS15 never invents one.
const PUBLIC_EVIDENCE_URL =
  /^https:\/\/github\.com\/mitchelldawkinsjr\/launch-and-own\/(?:issues|pull)\/\d+(?:#issuecomment-\d+)?$/;

export function isPublicEvidenceUrl(value) {
  return typeof value === 'string' && PUBLIC_EVIDENCE_URL.test(value);
}

export function assertPublicEvidenceUrls(urls, field = 'publicEvidence') {
  if (!Array.isArray(urls) || urls.length === 0 || urls.length > 8) {
    refuse('invalid_public_evidence', field + ' needs 1-8 public product-repo links', { field });
  }
  for (const url of urls) {
    if (!isPublicEvidenceUrl(url)) {
      refuse('invalid_public_evidence',
        field + ' may only carry public product-repo issue or pull-request links', { field });
    }
  }
  if (new Set(urls).size !== urls.length) {
    refuse('duplicate_entry', field + ' repeats the same link', { field });
  }
  return Object.freeze([...urls]);
}
