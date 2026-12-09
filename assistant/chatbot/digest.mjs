// Digest helper for values that legitimately contain non-integer numbers.
//
// The shared WS2 canonicalizer only accepts safe integers (so a provider
// manifest can never carry a float that round-trips differently). Provider
// evidence and the owner scope decision do contain dollar rates and ceilings,
// so they are normalised here: a non-integer number becomes a fixed-precision
// string before hashing. Two callers that see the same number therefore see
// the same digest, and a changed rate always changes it.

import { canonicalJson, sha256Hex } from '../../src/ws2-provisioning/index.mjs';

export function canonicalizeNumbers(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      const error = new Error('Cannot digest a non-finite number');
      error.code = 'digest_number_invalid';
      throw error;
    }
    return Number.isSafeInteger(value) ? value : 'n:' + value.toFixed(6);
  }
  if (Array.isArray(value)) return value.map(canonicalizeNumbers);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalizeNumbers(value[key]);
    return out;
  }
  return value;
}

export function stableDigest(value) {
  return sha256Hex(canonicalJson(canonicalizeNumbers(value)));
}
