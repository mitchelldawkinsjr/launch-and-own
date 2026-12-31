// WS27 explicit structured errors. Messages never echo raw specs, engine
// contents, tokens or customer content; callers get stable codes, fixed paths
// and bounded messages.

import { WS27_ERROR_SCHEMA, WS27_ERROR_VERSION } from './contract.js';

function freezeError(entry) {
  return Object.freeze({
    code: typeof entry?.code === 'string' && entry.code.length > 0 ? entry.code : 'ws27_error',
    path: typeof entry?.path === 'string' ? entry.path : '',
    message: typeof entry?.message === 'string' && entry.message.length > 0 ? entry.message : 'WS27 error'
  });
}

export function makeWs27Error({ code, path = '', message } = {}) {
  return freezeError({ code, path, message });
}

export function formatWs27Errors(errors) {
  return Object.freeze((Array.isArray(errors) ? errors : []).map(entry =>
    (entry.path ? entry.path + ': ' : '') + entry.code + ' - ' + entry.message
  ));
}

export class Ws27Error extends Error {
  constructor(code, message, errors = []) {
    const normalized = (Array.isArray(errors) ? errors : []).map(freezeError);
    const resolvedCode = typeof code === 'string' && code.length > 0 ? code : 'ws27_error';
    const rawMessage = typeof message === 'string' && message.length > 0 ? message : 'WS27 error';
    const displayMessage = rawMessage === resolvedCode || rawMessage.startsWith(resolvedCode + ': ')
      ? rawMessage
      : resolvedCode + ': ' + rawMessage;
    super(displayMessage);
    this.name = 'Ws27Error';
    this.code = resolvedCode;
    this.schema = WS27_ERROR_SCHEMA;
    this.version = WS27_ERROR_VERSION;
    this.errors = Object.freeze(normalized.length > 0
      ? normalized
      : [freezeError({ code: this.code, message: this.message })]);
    this.formattedErrors = formatWs27Errors(this.errors);
  }

  toJSON() {
    return Object.freeze({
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

export function errorFromList(errors, fallbackCode = 'ws27_error', fallbackMessage = 'WS27 error') {
  const list = (Array.isArray(errors) ? errors : []).map(freezeError);
  if (list.length === 0) return new Ws27Error(fallbackCode, fallbackMessage, []);
  const first = list[0];
  const message = list.length === 1
    ? first.message
    : first.message + ' (' + (list.length - 1) + ' more error' + (list.length === 2 ? '' : 's') + ')';
  return new Ws27Error(list.length === 1 ? first.code : fallbackCode, message, list);
}

export function wrapUnexpectedError(error, fallbackCode = 'unexpected_error') {
  if (error instanceof Ws27Error) return error;
  const raw = typeof error?.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)
    ? error.code
    : fallbackCode;
  const message = typeof error?.message === 'string' && error.message.length > 0 && error.message.length <= 240
    ? error.message
    : 'WS27 operation failed without exposing internal details';
  return new Ws27Error(raw, message, [{ code: raw, message }]);
}
