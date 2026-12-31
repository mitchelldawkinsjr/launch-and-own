// WS21 shared pure helpers: cloning, freezing, digests and validation shapes.
// Pure ESM only.

import {
  WS21_VALIDATION_SCHEMA,
  WS21_VALIDATION_VERSION
} from './contract.mjs';

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function cloneJson(value, label = 'value') {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    throw new TypeError(label + ' must be JSON-serializable');
  }
}

export function freezeDeep(value) {
  if (Array.isArray(value)) {
    for (const entry of value) freezeDeep(entry);
    return Object.freeze(value);
  }
  if (isPlainObject(value)) {
    for (const entry of Object.values(value)) freezeDeep(entry);
    return Object.freeze(value);
  }
  return value;
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (isPlainObject(value)) {
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + canonicalJson(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
}

// FNV-1a 64-bit (two 32-bit lanes) pure digit digest for evidence binding.
// Evidence only; cryptographic file digests are computed by WS20/Node.
export function digestText(text) {
  const input = String(text);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + index;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function makeError({ code, path = '', message }) {
  return Object.freeze({
    code: typeof code === 'string' && code.length > 0 ? code : 'ws21_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS21 validation error'
  });
}

export function finalizeValidation(errors, extra = {}) {
  const list = Array.isArray(errors) ? errors.map(entry => makeError(entry)) : [];
  return freezeDeep({
    schema: WS21_VALIDATION_SCHEMA,
    version: WS21_VALIDATION_VERSION,
    ok: list.length === 0,
    ...extra,
    errors: Object.freeze(list),
    formattedErrors: Object.freeze(list.map(entry =>
      (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message
    ))
  });
}

export function checkOptions(options, label, allowed) {
  const opts = options === undefined ? {} : options;
  if (!isPlainObject(opts)) throw new TypeError(label + ' options must be an object');
  for (const key of Object.keys(opts)) {
    if (!allowed.includes(key)) {
      throw new TypeError('Unknown ' + label + ' option: ' + String(key).slice(0, 80));
    }
  }
  return opts;
}

export function isHex64(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function boundedString(value, maxChars) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxChars;
}
