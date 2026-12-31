// WS25 explicit structured errors. Messages never echo untrusted model or
// caller values; callers get a stable code, path and bounded message.

import { WS25_ERROR_SCHEMA, WS25_ERROR_VERSION } from './contract.js';
import { freezeDeep } from '../ws23-verify/shared.js';

export function makeWs25Error({ code, path = '', message }) {
  return Object.freeze({
    code: typeof code === 'string' && code.length > 0 ? code : 'ws25_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS25 adapter error'
  });
}

export function formatWs25Errors(errors) {
  return Object.freeze((Array.isArray(errors) ? errors : []).map(entry =>
    (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message
  ));
}

export class Ws25AdapterError extends Error {
  constructor(code, message, errors = []) {
    const normalized = (Array.isArray(errors) ? errors : []).map(entry => makeWs25Error(entry));
    super(typeof message === 'string' && message.length > 0 ? message : 'WS25 adapter error');
    this.name = 'Ws25AdapterError';
    this.code = typeof code === 'string' && code.length > 0 ? code : 'ws25_error';
    this.schema = WS25_ERROR_SCHEMA;
    this.version = WS25_ERROR_VERSION;
    this.errors = Object.freeze(normalized);
    this.formattedErrors = formatWs25Errors(this.errors);
  }

  toJSON() {
    return freezeDeep({
      schema: this.schema,
      version: this.version,
      name: this.name,
      code: this.code,
      message: this.message,
      errors: this.errors,
      formattedErrors: this.formattedErrors
    });
  }
}

export function errorFromList(errors, fallbackCode = 'ws25_error') {
  const list = (Array.isArray(errors) ? errors : []).map(entry => makeWs25Error(entry));
  if (list.length === 0) return new Ws25AdapterError(fallbackCode, 'WS25 adapter error', []);
  const code = list.length === 1 ? list[0].code : fallbackCode;
  const first = list[0];
  const message = list.length === 1
    ? first.message
    : first.message + ' (' + (list.length - 1) + ' more validation error' + (list.length === 2 ? '' : 's') + ')';
  return new Ws25AdapterError(code, message, list);
}
