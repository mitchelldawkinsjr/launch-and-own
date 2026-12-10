// WS15 — small structural guards shared by the release records.
//
// These helpers keep every builder strict about shape: an unexpected field is
// refused instead of being ignored, so a future caller cannot slip an
// unreviewed claim (or a secret) into a release artefact.

import { refuse } from './errors.mjs';

export function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function exactKeys(value, required, optional = []) {
  if (!isPlainObject(value)) return false;
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return keys.every(key => allowed.has(key)) &&
    required.every(key => Object.hasOwn(value, key));
}

export function oneOf(value, allowed) {
  return typeof value === 'string' && allowed.includes(value);
}

export function isoOrRefuse(value, field) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) ||
      Number.isNaN(Date.parse(value))) {
    refuse('invalid_timestamp', field + ' must be an ISO-8601 timestamp', { field });
  }
  return value;
}

export function textOrRefuse(value, field, { min = 1, max = 300 } = {}) {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    refuse('invalid_text', field + ' must be ' + min + '-' + max + ' characters', { field });
  }
  return value;
}

export function uniqueStrings(values, field, { min = 0, max = 32 } = {}) {
  if (!Array.isArray(values) || values.length < min || values.length > max ||
      values.some(value => typeof value !== 'string' || value.length < 1)) {
    refuse('invalid_list', field + ' must be a list of ' + min + '-' + max + ' strings', { field });
  }
  if (new Set(values).size !== values.length) {
    refuse('duplicate_entry', field + ' contains a duplicate entry', { field });
  }
  return values;
}

export function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item, seen);
  return value;
}
