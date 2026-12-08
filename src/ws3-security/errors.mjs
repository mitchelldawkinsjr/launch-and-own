// WS3 security-contract errors.
//
// Every rejection is a stable machine code plus a plain sentence. Codes are
// contract: the UI maps them to owner language, the wiring stream logs them and
// tests assert them. Do not reuse a code for another meaning; add a new one.

export class SecurityContractError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'SecurityContractError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function fail(code, message, details) {
  throw new SecurityContractError(code, message, details);
}

export function isSecurityContractError(error) {
  return error instanceof SecurityContractError;
}
