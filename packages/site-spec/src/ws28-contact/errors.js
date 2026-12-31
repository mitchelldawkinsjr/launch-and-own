// WS28 explicit structured errors. Messages never echo untrusted submission,
// configuration or evidence values; callers get a stable code, fixed path and
// bounded message.

import { WS28_ERROR_SCHEMA, WS28_ERROR_VERSION } from './contract.js';
import { freezeDeep } from '../ws23-verify/shared.js';

export function makeWs28Error({ code, path = '', message }) {
  return Object.freeze({
    code: typeof code === 'string' && code.length > 0 ? code : 'ws28_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS28 contact adapter error'
  });
}

export function formatWs28Errors(errors) {
  return Object.freeze((Array.isArray(errors) ? errors : []).map(entry =>
    (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message
  ));
}

export class Ws28ContactError extends Error {
  constructor(code, message, errors = []) {
    const normalized = (Array.isArray(errors) ? errors : []).map(entry => makeWs28Error(entry));
    super(typeof message === 'string' && message.length > 0 ? message : 'WS28 contact adapter error');
    this.name = 'Ws28ContactError';
    this.code = typeof code === 'string' && code.length > 0 ? code : 'ws28_error';
    this.schema = WS28_ERROR_SCHEMA;
    this.version = WS28_ERROR_VERSION;
    this.errors = Object.freeze(normalized);
    this.formattedErrors = formatWs28Errors(this.errors);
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

export function errorFromList(errors, fallbackCode = 'ws28_error') {
  const list = (Array.isArray(errors) ? errors : []).map(entry => makeWs28Error(entry));
  if (list.length === 0) return new Ws28ContactError(fallbackCode, 'WS28 contact adapter error', []);
  const code = list.length === 1 ? list[0].code : fallbackCode;
  const first = list[0];
  const message = list.length === 1
    ? first.message
    : first.message + ' (' + (list.length - 1) + ' more validation error' + (list.length === 2 ? '' : 's') + ')';
  return new Ws28ContactError(code, message, list);
}
