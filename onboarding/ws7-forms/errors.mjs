// A named refusal from the forms adapter. Every refusal is a stable code so the
// wiring stream can map it to owner-facing copy without reading a message.
export class FormsAdapterError extends Error {
  constructor(code, details) {
    super('Forms adapter refused (' + code + ')');
    this.name = 'FormsAdapterError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function refuse(code, details) {
  throw new FormsAdapterError(code, details);
}

export function isFormsAdapterError(error) {
  return error instanceof FormsAdapterError;
}
