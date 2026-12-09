// A named refusal from an existing-toolkit adapter. Every refusal carries a
// stable code so the wiring stream can map it to owner copy without reading a
// message, and so a test can assert that a guard fired instead of a provider.
export class ExistingAdapterError extends Error {
  constructor(code, details) {
    super('Existing toolkit adapter refused (' + code + ')');
    this.name = 'ExistingAdapterError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function refuse(code, details) {
  throw new ExistingAdapterError(code, details);
}

export function isExistingAdapterError(error) {
  return error instanceof ExistingAdapterError;
}
