// WS22 pure shared helpers: canonical JSON, deterministic evidence digests,
// structured validation results and option/callback guards. No Node built-ins,
// DOM globals or network calls.

import {
  WS22_VALIDATION_SCHEMA,
  WS22_VALIDATION_VERSION
} from './contract.mjs';

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function cloneJson(value, label = 'value') {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    throw new TypeError(label + ' must be JSON-serializable');
  }
  if (text === undefined) throw new TypeError(label + ' must be JSON-serializable');
  return JSON.parse(text);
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

// Pure deterministic 256-bit evidence digest: eight FNV-1a-style 32-bit lanes
// with distinct seeds and mixing constants, emitted as 64 lowercase hex chars.
export function digestText(text) {
  const input = String(text);
  const lanes = [
    0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35,
    0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5
  ];
  const primes = [
    0x01000193, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f,
    0x165667b1, 0xd3a2646c, 0xfd7046c5, 0x9e3779b1
  ];
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    for (let lane = 0; lane < lanes.length; lane += 1) {
      let value = (lanes[lane] ^ (code + index * (lane + 1) + lane * 0x9e37)) >>> 0;
      value = Math.imul(value, primes[lane]) >>> 0;
      value = (value ^ (value >>> 15)) >>> 0;
      value = Math.imul(value, primes[(lane + 3) % primes.length]) >>> 0;
      lanes[lane] = (value ^ (value >>> 13)) >>> 0;
    }
  }
  return lanes.map(value => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

export function makeError({ code, path = '', message }) {
  return Object.freeze({
    code: typeof code === 'string' && code.length > 0 ? code : 'ws22_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS22 validation error'
  });
}

export function finalizeValidation(errors, extra = {}) {
  const list = Array.isArray(errors) ? errors.map(entry => makeError(entry)) : [];
  return freezeDeep({
    schema: WS22_VALIDATION_SCHEMA,
    version: WS22_VALIDATION_VERSION,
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

export function isHex16(value) {
  return typeof value === 'string' && /^[a-f0-9]{16}$/.test(value);
}

export function boundedString(value, maxChars) {
  return typeof value === 'string' && value.length > 0 && value.length <= maxChars;
}

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
