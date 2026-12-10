// WS15 — release and documentation errors.
//
// Every refusal carries a stable code so a report can name what was rejected
// without echoing the value that was rejected (a credential, an email, a URL
// or a provider identifier).

export class ReleaseError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'ReleaseError';
    this.code = code;
    this.details = details;
  }
}

export function isReleaseError(error) {
  return Boolean(error) && error.name === 'ReleaseError' &&
    typeof error.code === 'string';
}

export function refuse(code, message, details) {
  throw new ReleaseError(code, message, details ?? null);
}
