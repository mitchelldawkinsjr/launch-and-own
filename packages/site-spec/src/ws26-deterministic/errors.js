// WS26 explicit structured errors. Messages never echo raw specs, model data,
// tokens or customer content; callers get stable codes, fixed paths and
// bounded messages.

import { WS26_ERROR_SCHEMA, WS26_ERROR_VERSION } from './contract.js';
import { freezeDeep } from '../ws23-verify/shared.js';

export function makeWs26Error({ code, path = '', message } = {}) {
  return Object.freeze({
    code: typeof code === 'string' && code.length > 0 ? code : 'ws26_error',
    path: typeof path === 'string' ? path : '',
    message: typeof message === 'string' && message.length > 0 ? message : 'WS26 error'
  });
}

export function formatWs26Errors(errors) {
  return Object.freeze((Array.isArray(errors) ? errors : []).map(entry =>
    (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message
  ));
}

export class Ws26Error extends Error {
  constructor(code, message, errors = []) {
    const normalized = (Array.isArray(errors) ? errors : []).map(entry => makeWs26Error(entry));
    const resolvedCode = typeof code === 'string' && code.length > 0 ? code : 'ws26_error';
    const rawMessage = typeof message === 'string' && message.length > 0 ? message : 'WS26 error';
    const displayMessage = rawMessage === resolvedCode || rawMessage.startsWith(resolvedCode + ': ')
      ? rawMessage
      : resolvedCode + ': ' + rawMessage;
    super(displayMessage);
    this.name = 'Ws26Error';
    this.code = resolvedCode;
    this.schema = WS26_ERROR_SCHEMA;
    this.version = WS26_ERROR_VERSION;
    this.errors = Object.freeze(normalized.length > 0
      ? normalized
      : [makeWs26Error({ code: this.code, message: this.message })]);
    this.formattedErrors = formatWs26Errors(this.errors);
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

export function errorFromList(errors, fallbackCode = 'ws26_error', fallbackMessage = 'WS26 error') {
  const list = (Array.isArray(errors) ? errors : []).map(entry => makeWs26Error(entry));
  if (list.length === 0) return new Ws26Error(fallbackCode, fallbackMessage, []);
  const first = list[0];
  const message = list.length === 1
    ? first.message
    : first.message + ' (' + (list.length - 1) + ' more error' + (list.length === 2 ? '' : 's') + ')';
  return new Ws26Error(list.length === 1 ? first.code : fallbackCode, message, list);
}

export function wrapUnexpectedError(error, fallbackCode = 'unexpected_error') {
  if (error instanceof Ws26Error) return error;
  const raw = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : fallbackCode;
  const message = typeof error?.message === 'string' && error.message.length > 0 && error.message.length <= 240
    ? error.message
    : 'WS26 operation failed without exposing internal details';
  return new Ws26Error(raw, message, [makeWs26Error({ code: raw, message })]);
}
