// WS5 descriptive validation errors (M2 hub #313, work thread #331).
//
// Every validator result carries structured, frozen error objects that name the
// page, module index, module id, field and full path when those apply. Messages
// are human-readable and never echo secret values or opaque scope keys. Pure
// ESM: no Node built-ins, DOM globals, network or callbacks.

import { SECRET_PATTERNS, scanSecrets } from '../../../../src/ws3-define/index.mjs';

export const VALIDATION_ERROR_SCHEMA = 'launch-and-own/validation-error';
export const VALIDATION_ERROR_VERSION = 1;
export const ERROR_SEVERITIES = Object.freeze(['error', 'warning']);

// Keeps the text before the first secret-like match (so paths stay useful) and
// drops the rest, because a match can cover only the start of a secret (PEM).
function redactText(text) {
  const starts = SECRET_PATTERNS.map(entry => text.search(entry.pattern)).filter(index => index >= 0);
  return starts.length > 0 ? text.slice(0, Math.min(...starts)) + '[redacted]' : text;
}

// Frozen deep copy of plain data with secret-like string values redacted.
export function redactSecrets(value) {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return Object.freeze(value.map(redactSecrets));
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactSecrets(item)])
    ));
  }
  return value;
}

export function safeLabel(value) {
  const text = typeof value === 'string' ? value : String(value);
  if (scanSecrets(text).length > 0) return '[redacted]';
  return text.length > 48 ? text.slice(0, 45) + '...' : text;
}

export function describeValue(value) {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') {
    if (scanSecrets(value).length > 0) return '[redacted]';
    return value.length > 40 ? JSON.stringify(value.slice(0, 37) + '...') : JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (Array.isArray(value)) return 'an array';
  if (typeof value === 'function') return 'a function';
  if (typeof value === 'object') return 'an object';
  return typeof value;
}

export function makeError({
  code,
  message,
  path = '',
  page = null,
  moduleIndex = null,
  moduleId = null,
  field = null,
  hint = null,
  severity = 'error'
} = {}) {
  if (typeof code !== 'string' || code.length === 0) {
    throw new TypeError('Validation error code must be a non-empty string');
  }
  const normalizedModuleId = typeof moduleId === 'string' ? moduleId : null;
  const normalizedField = typeof field === 'string' && field.length > 0 ? field : null;
  const normalizedPage = typeof page === 'string' && page.length > 0 ? page : null;
  const normalizedPath = typeof path === 'string' ? path : '';
  return redactSecrets({
    code,
    severity:ERROR_SEVERITIES.includes(severity) ? severity : 'error',
    message: typeof message === 'string' ? message : String(message ?? ''),
    path: normalizedPath,
    page: normalizedPage,
    moduleIndex: Number.isInteger(moduleIndex) && moduleIndex >= 0 ? moduleIndex : null,
    moduleId: normalizedModuleId,
    field: normalizedField,
    hint: typeof hint === 'string' && hint.length > 0 ? hint : null
  });
}

export function specContext(field = null, path = '') {
  return Object.freeze({
    page: null,
    moduleIndex: null,
    moduleId: null,
    field: field ?? null,
    path
  });
}

export function moduleContext({
  page = null,
  moduleIndex = null,
  moduleId = null,
  field = null
} = {}) {
  return Object.freeze({
    page: typeof page === 'string' && page.length > 0 ? page : null,
    moduleIndex: Number.isInteger(moduleIndex) && moduleIndex >= 0 ? moduleIndex : null,
    moduleId: typeof moduleId === 'string' && moduleId.length > 0 ? moduleId : null,
    field: field ?? null
  });
}

export function pageContext(page, field = null) {
  return Object.freeze({
    page: typeof page === 'string' && page.length > 0 ? page : null,
    moduleIndex: null,
    moduleId: null,
    field: field ?? null
  });
}

export function formatValidationError(error) {
  if (!error || typeof error !== 'object') return String(error);
  const parts = [];
  if (error.page !== null && error.page !== undefined) parts.push('page ' + error.page);
  if (error.moduleIndex !== null && error.moduleIndex !== undefined) {
    parts.push(
      'module ' + error.moduleIndex +
      (error.moduleId ? ' (' + safeLabel(error.moduleId) + ')' : '')
    );
  } else if (error.moduleId) {
    parts.push('module ' + safeLabel(error.moduleId));
  }
  if (error.field) parts.push('field ' + error.field);
  if (error.path) parts.push('at ' + error.path);
  const prefix = parts.length > 0 ? parts.join(' / ') + ': ' : '';
  const hint = error.hint ? ' Hint: ' + error.hint : '';
  return prefix + error.message + ' [' + error.code + ']' + hint;
}

export function formatValidationErrors(errors) {
  if (!Array.isArray(errors)) {
    throw new TypeError('formatValidationErrors expects an array of errors');
  }
  return errors.map(formatValidationError).join('\n');
}
