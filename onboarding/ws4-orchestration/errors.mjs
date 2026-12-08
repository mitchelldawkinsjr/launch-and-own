// WS4 orchestration errors.
//
// Every refusal in this directory is a stable machine code plus a plain
// sentence, following the WS2/WS3 convention. Codes are contract: the UI maps
// them to owner language, the wiring stream logs them, and tests assert them.
// Do not reuse a code for a different meaning; add a new one instead.
//
// When a WS2 or WS3 contract refusal is the honest answer, its code is
// re-thrown unchanged (same code, same meaning) with job context added to
// `details`, so owners and logs keep one vocabulary across the stack.

export class OrchestrationError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'OrchestrationError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function fail(code, message, details) {
  throw new OrchestrationError(code, message, details);
}

export function isOrchestrationError(error) {
  return error instanceof OrchestrationError;
}

// Re-throw a non-orchestration error with its own stable code preserved, so a
// WS2 `approval_expired` or a WS3 `write_permit_consumed` surfaces unchanged
// instead of being flattened into a generic orchestration failure.
export function rethrow(error, context = {}) {
  if (error instanceof OrchestrationError) throw error;
  if (error && typeof error.code === 'string') {
    throw new OrchestrationError(error.code, error.message, { ...error.details, ...context });
  }
  throw error;
}
