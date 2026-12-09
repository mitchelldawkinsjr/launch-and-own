// WS12 operational inventory errors.
//
// A refusal carries a stable code so the wiring stream can choose owner copy
// without parsing a message. Nothing here performs I/O.

export class OperationalError extends Error {
  constructor(code, message, details = null) {
    super(message || code);
    this.name = 'OperationalError';
    this.code = code;
    if (details !== null) this.details = details;
  }
}

export function isOperationalError(error) {
  return error instanceof OperationalError && typeof error.code === 'string';
}

export function fail(code, message, details = null) {
  throw new OperationalError(code, message, details);
}
