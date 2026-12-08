// WS2 provisioning-contract errors.
//
// Every rejection in this directory is a stable machine code plus a plain
// sentence. Codes are part of the contract: the UI maps them to owner language,
// the wiring stream logs them, and tests assert them. Do not reuse a code for a
// different meaning; add a new one instead.

export class ProvisioningContractError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'ProvisioningContractError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function fail(code, message, details) {
  throw new ProvisioningContractError(code, message, details);
}

export function isProvisioningContractError(error) {
  return error instanceof ProvisioningContractError;
}
