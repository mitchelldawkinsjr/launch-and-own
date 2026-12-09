// WS10 catalogue errors.
//
// A refusal always carries a stable code so the wiring stream can turn it into
// owner copy without parsing a message. Nothing here performs I/O.

export class CatalogError extends Error {
  constructor(code, message, details = null) {
    super(message || code);
    this.name = 'CatalogError';
    this.code = code;
    if (details !== null) this.details = details;
  }
}

export function isCatalogError(error) {
  return error instanceof CatalogError && typeof error.code === 'string';
}

export function refuse(code, message, details = null) {
  throw new CatalogError(code, message, details);
}
