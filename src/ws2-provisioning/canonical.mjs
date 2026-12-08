// Deterministic serialization and digests for every WS2 trust-bearing value.
//
// The imported-site contract (docs/contracts/IMPORTED_SITE_CONTRACTS.md §2.2)
// already binds approvals with RFC 8785 JSON Canonicalization Scheme (JCS) plus
// SHA-256. WS2 uses the same scheme so one approval vocabulary spans ZIP launch,
// optional services and imported edits.
//
// WS2 is stricter than general JCS in one deliberate way: numbers must be safe
// integers. Provisioning manifests carry counts, limits and epoch seconds; they
// carry no measured floating-point values. Rejecting fractions removes the one
// place where JavaScript and another runtime could serialize differently.

import { createHash } from 'node:crypto';
import { fail } from './errors.mjs';

export const CANONICALIZATION = 'rfc8785-jcs-safe-integers-v1';
export const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const isPlainObject = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function encode(value, path, seen) {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      if (LONE_SURROGATE.test(value)) {
        fail('invalid_canonical_value', 'Canonical JSON refuses a lone surrogate at ' + path);
      }
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
        fail('invalid_canonical_value',
          'Canonical JSON only accepts safe integers (got ' + String(value) + ' at ' + path + ')');
      }
      return String(value);
    case 'object':
      break;
    default:
      fail('invalid_canonical_value',
        'Canonical JSON cannot encode ' + typeof value + ' at ' + path);
  }
  if (seen.has(value)) fail('canonical_cycle', 'Canonical JSON refuses a cycle at ' + path);
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return '[' + value.map((item, index) => encode(item, path + '[' + index + ']', seen)).join(',') + ']';
    }
    if (!isPlainObject(value)) {
      fail('invalid_canonical_value',
        'Canonical JSON only accepts plain objects at ' + path);
    }
    for (const key of Object.keys(value)) {
      if (value[key] === undefined) {
        fail('invalid_canonical_value', 'Canonical JSON refuses undefined at ' + path + '.' + key);
      }
    }
    // JCS sorts by UTF-16 code units, which is what Array#sort does by default.
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + encode(value[key], path + '.' + key, seen)).join(',') + '}';
  } finally {
    seen.delete(value);
  }
}

export function canonicalJson(value) {
  return encode(value, '$', new Set());
}

export function sha256Hex(text) {
  if (typeof text !== 'string') fail('invalid_digest_input', 'sha256Hex needs a string');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function digestOf(value) {
  return sha256Hex(canonicalJson(value));
}

export function isDigest(value) {
  return typeof value === 'string' && DIGEST_PATTERN.test(value);
}

export function assertDigest(value, label) {
  if (!isDigest(value)) fail('invalid_digest', label + ' must be 64 lowercase hex characters');
  return value;
}

export function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}
