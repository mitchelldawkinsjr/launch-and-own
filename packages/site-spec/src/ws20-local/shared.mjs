// WS20 shared pure helpers: error type, option validation, JSON cloning,
// deterministic digests, secret-safe error fields and executable-value scan.
// Pure ESM: no Node built-ins, DOM globals, dynamic imports or network calls.

import { ws2, ws3 } from './repository.mjs';
import {
  WS20_ERROR_SCHEMA,
  WS20_ERROR_VERSION
} from './contract.mjs';

export class Ws20LocalError extends Error {
  constructor(code, message, errors = []) {
    super(message);
    this.name = 'Ws20LocalError';
    this.code = typeof code === 'string' && code.length > 0 ? code : 'ws20_local_error';
    this.schema = WS20_ERROR_SCHEMA;
    this.version = WS20_ERROR_VERSION;
    this.errors = Object.freeze(Array.isArray(errors) ? [...errors] : []);
  }
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function safeLabel(value) {
  if (typeof value !== 'string') return 'value';
  const trimmed = value.trim();
  if (trimmed.length === 0) return 'value';
  if (trimmed.length > 80) return trimmed.slice(0, 80) + '...';
  if (!/^[A-Za-z0-9_.:@/-]+$/.test(trimmed)) return trimmed.replace(/[^A-Za-z0-9_.:@/-]+/g, '?').slice(0, 80);
  return trimmed;
}

export function checkOptions(options, label, allowed) {
  if (options === undefined) return {};
  if (!isPlainObject(options)) throw new TypeError(label + ' options must be an object');
  const allowedList = Array.isArray(allowed) ? allowed : [];
  for (const key of Object.keys(options)) {
    if (!allowedList.includes(key)) {
      throw new TypeError('Unknown ' + label + ' option: ' + safeLabel(key));
    }
  }
  return options;
}

export function cloneJson(value, label = 'value') {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    throw new Ws20LocalError('invalid_json_value', label + ' must be JSON-serializable', [makeError({
      code: 'invalid_json_value',
      path: '',
      message: label + ' must be JSON-serializable'
    })]);
  }
  if (text === undefined) {
    throw new Ws20LocalError('invalid_json_value', label + ' must be JSON-serializable', [makeError({
      code: 'invalid_json_value',
      path: '',
      message: label + ' must be JSON-serializable'
    })]);
  }
  return JSON.parse(text);
}

export function freezeDeep(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (!Object.isFrozen(value)) {
    if (Array.isArray(value)) {
      for (const item of value) freezeDeep(item, seen);
    } else {
      for (const item of Object.values(value)) freezeDeep(item, seen);
    }
    Object.freeze(value);
  }
  return value;
}

export function makeError({ code, path = '', message, field = null, page = null, moduleIndex = null, moduleId = null, hint = null }) {
  return Object.freeze({
    code: typeof code === 'string' && code.length > 0 ? code : 'ws20_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS20 validation error',
    field: typeof field === 'string' && field.length > 0 ? field : null,
    page: typeof page === 'string' && page.length > 0 ? page : null,
    moduleIndex: Number.isInteger(moduleIndex) ? moduleIndex : null,
    moduleId: typeof moduleId === 'string' && moduleId.length > 0 ? moduleId : null,
    hint: typeof hint === 'string' || hint === null ? hint : null
  });
}

export function normalizeErrors(errors, fallbackCode = 'ws20_error') {
  if (!Array.isArray(errors)) return Object.freeze([]);
  return Object.freeze(errors.map(entry => makeError({
    code: typeof entry?.code === 'string' && entry.code.length > 0 ? entry.code : fallbackCode,
    path: typeof entry?.path === 'string' ? entry.path : '',
    message: typeof entry?.message === 'string' && entry.message.length > 0 ? entry.message : fallbackCode,
    field: typeof entry?.field === 'string' ? entry.field : null,
    page: typeof entry?.page === 'string' ? entry.page : null,
    moduleIndex: Number.isInteger(entry?.moduleIndex) ? entry.moduleIndex : null,
    moduleId: typeof entry?.moduleId === 'string' ? entry.moduleId : null,
    hint: typeof entry?.hint === 'string' || entry?.hint === null ? (entry?.hint ?? null) : null
  })));
}

export function formatErrors(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return '';
  return errors.map(entry => {
    const code = typeof entry?.code === 'string' ? entry.code : 'ws20_error';
    const path = typeof entry?.path === 'string' && entry.path.length > 0 ? entry.path : '$';
    const message = typeof entry?.message === 'string' ? entry.message : 'WS20 validation error';
    return code + ' ' + path + ': ' + message;
  }).join('\n');
}

export function safeErrorMessage(error, fallback) {
  if (error instanceof Error && typeof error.message === 'string' &&
    error.message.length > 0 && error.message.length <= 240 &&
    ws3.validateNoSecrets(error.message).ok) {
    return error.message;
  }
  return fallback;
}

export function digestCanonical(value) {
  return ws2.sha256Hex(ws2.canonicalJson(value));
}

export function sha256Text(value) {
  return ws2.sha256Hex(value);
}

export function utf8Bytes(value) {
  return ws3.utf8ByteLength(value);
}

export function escapeHtml(value) {
  return ws3.escapeHtml(String(value));
}

export function scanExecutableValues(value, path = '$', found = [], seen = new WeakSet()) {
  if (typeof value === 'function' || typeof value === 'symbol') {
    found.push(makeError({
      code: 'executable_value_refused',
      path,
      message: 'Executable or non-JSON values are refused by the local preview contract'
    }));
    return found;
  }
  if (!value || typeof value !== 'object') return found;
  if (seen.has(value)) {
    found.push(makeError({
      code: 'cyclic_value_refused',
      path,
      message: 'Cyclic object graphs are refused by the local preview contract'
    }));
    return found;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanExecutableValues(item, path + '[' + index + ']', found, seen));
    return found;
  }
  for (const key of Object.keys(value)) {
    scanExecutableValues(value[key], path + '.' + key, found, seen);
  }
  return found;
}

export function assertSafeRelativePath(pathValue, { path = 'path', maxLength = 260 } = {}) {
  if (typeof pathValue !== 'string' || pathValue.length === 0 || pathValue.length > maxLength) {
    return makeError({
      code: 'unsafe_path',
      path,
      message: 'Path must be a bounded relative POSIX path'
    });
  }
  if (pathValue.startsWith('/') || pathValue.includes('\\') || pathValue.includes('\0')) {
    return makeError({
      code: 'unsafe_path',
      path,
      message: 'Path must not be absolute or contain backslashes'
    });
  }
  if (/[?#%]/.test(pathValue)) {
    return makeError({
      code: 'unsafe_path',
      path,
      message: 'Path must not contain queries, fragments or percent encodings'
    });
  }
  const segments = pathValue.split('/');
  if (segments.some(segment => segment.length === 0 || segment === '.' || segment === '..')) {
    return makeError({
      code: 'unsafe_path',
      path,
      message: 'Path must not contain empty, dot or parent segments'
    });
  }
  return null;
}

export function validateSiteId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{1,47}$/.test(id);
}

export function isPlainObjectStrict(value) {
  if (!isPlainObject(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
