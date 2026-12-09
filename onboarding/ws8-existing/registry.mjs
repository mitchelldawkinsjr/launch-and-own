// Incremental migration registry.
//
// A service is migrated, verified and promoted on its own. A blocked assistant
// (#165) or a failing email adapter must not stop the domain adapter from
// shipping, and only one service may be mid-migration at a time so a shared
// owner session never carries two half-applied resources.
//
// Promotion is not a free-text state write, and it is not driven by a
// caller-supplied evidence object. `live` can only be reached through
// `promote`, which loads three trusted records through the readers the wiring
// injected at creation — the applied activation, the owner's stored consent and
// the live provider observation — binds the consent and the observation to that
// exact applied receipt, and re-runs the consented live-evidence gate on what
// it loaded. A promote caller cannot assert `ownerAccepted`, `liveProvider` or
// a provider observation. `record` cannot jump to `live` or `verified`.
import { digestOf } from '../../src/ws2-provisioning/index.mjs';
import { ExistingAdapterError } from './errors.mjs';
import { WS8_SERVICE_IDS, findExistingService } from './catalog.mjs';
import { assertExistingReviewUnchanged } from './review.mjs';
import {
  EXISTING_EVIDENCE_SOURCE,
  EXISTING_EVIDENCE_VERSION,
  verifyExistingLiveEvidence
} from './evidence.mjs';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const nowSeconds = () => Math.floor(Date.now() / 1000);

function belongsToReview(record, review) {
  return record && typeof record === 'object' && !Array.isArray(record) &&
    record.service === review.service && record.jobId === review.site.jobId &&
    record.githubUserId === review.owner.githubUserId &&
    record.cloudflareAccountId === review.owner.cloudflareAccountId &&
    record.reviewDigest === review.reviewDigest;
}

export const MIGRATION_STATES = Object.freeze([
  'not_started', // no review yet
  'in_progress', // one exact review is being applied
  'applied',     // provider state recorded, not yet verified
  'verified',    // consented live evidence matched
  'live',        // owner-observable; release matrix still governs availability
  'failed',
  'withdrawn'
]);

const NEXT = Object.freeze({
  not_started: 'build-review',
  in_progress: 'finish-or-reconcile',
  applied: 'collect-live-evidence',
  verified: 'request-owner-acceptance',
  live: 'none',
  failed: 'reconcile-or-resume',
  withdrawn: 'new-review-required'
});

// States only a verified promotion may set. `record` is for lifecycle
// bookkeeping (started, applied, failed, withdrawn), never for a claim.
const PROMOTION_ONLY = new Set(['verified', 'live']);

function normalizeStates(initial) {
  const states = new Map();
  for (const service of WS8_SERVICE_IDS) states.set(service, 'not_started');
  if (initial && typeof initial === 'object') {
    for (const [service, value] of Object.entries(initial)) {
      if (!findExistingService(service)) refuse('unknown_existing_service');
      if (!MIGRATION_STATES.includes(value)) refuse('invalid_migration_state');
      states.set(service, value);
    }
  }
  return states;
}

/**
 * @param {object} [options]
 * @param {object} [options.states] initial lifecycle states (tests/fixtures only)
 * @param {(input: {service: string, review: object}) => Promise<object|null>} [options.readActivation]
 *   trusted reader for the exact applied activation record.
 * @param {(input: {service: string, review: object}) => Promise<object|null>} [options.readConsent]
 *   trusted reader for the owner's stored acceptance of this exact review:
 *   `{ownerAccepted: true, consentId, consentedAt}`.
 * @param {(input: {service: string, review: object, receipt: object}) => Promise<object|null>} [options.readObservation]
 *   trusted reader for the live provider observation of the applied receipt:
 *   `{liveProvider: true, observedAt, claims, correlation}`.
 *   All three are refused at `promote` when missing, so a caller-supplied
 *   object is never authority.
 */
export function createMigrationRegistry({
  states: initial, readActivation, readConsent, readObservation
} = {}) {
  const states = normalizeStates(initial);
  const details = new Map();
  const history = [];

  function status(service) {
    if (!findExistingService(service)) refuse('unknown_existing_service');
    return Object.freeze({
      service,
      state: states.get(service),
      next: NEXT[states.get(service)],
      detail: details.get(service) ?? null
    });
  }

  function plan() {
    return Object.freeze(WS8_SERVICE_IDS.map(service => status(service)));
  }

  function begin({ service } = {}) {
    if (!findExistingService(service)) refuse('unknown_existing_service');
    const current = states.get(service);
    if (['applied', 'verified', 'live'].includes(current)) refuse('already_migrated');
    if (current === 'in_progress') refuse('migration_in_progress');
    const other = WS8_SERVICE_IDS.find(candidate =>
      candidate !== service && states.get(candidate) === 'in_progress');
    if (other) refuse('another_migration_in_progress', { service: other });
    states.set(service, 'in_progress');
    details.set(service, { startedAt: nowSeconds() });
    history.push({ service, state: 'in_progress', at: nowSeconds() });
    return status(service);
  }

  function record({ service, state, detail = null } = {}) {
    if (!findExistingService(service)) refuse('unknown_existing_service');
    if (!MIGRATION_STATES.includes(state)) refuse('invalid_migration_state');
    if (PROMOTION_ONLY.has(state)) refuse('promotion_required');
    states.set(service, state);
    details.set(service, detail ?? details.get(service) ?? null);
    history.push({ service, state, at: nowSeconds() });
    return status(service);
  }

  /**
   * Promote one service only from trusted sources: the applied activation, the
   * owner's stored consent and the live provider observation, all loaded
   * through the readers injected at creation and all bound to the same applied
   * receipt. The evidence envelope is built here from those records alone — a
   * local proof, a merged pull request, an injected fake or a promote-time
   * caller argument never qualifies.
   */
  async function promote({ service, review } = {}) {
    if (!findExistingService(service)) refuse('unknown_existing_service');
    const current = states.get(service);
    if (current === 'live') return Object.freeze({ promoted: false, reason: 'already_live', ...status(service) });
    if (current !== 'applied' && current !== 'verified') refuse('migration_not_applied');
    if (typeof readActivation !== 'function' || typeof readConsent !== 'function' ||
        typeof readObservation !== 'function')
      refuse('promotion_store_required');
    if (!review || review.service !== service || typeof review.reviewDigest !== 'string')
      refuse('review_required');
    assertExistingReviewUnchanged(review);

    let activation = null;
    try {
      activation = await readActivation({ service, review });
    } catch {
      activation = null;
    }
    if (!activation || typeof activation !== 'object' || Array.isArray(activation) ||
        activation.status !== 'applied' || activation.service !== service ||
        activation.jobId !== review.site.jobId ||
        activation.reviewDigest !== review.reviewDigest ||
        !activation.receipt || typeof activation.receipt !== 'object' ||
        Array.isArray(activation.receipt))
      refuse('applied_activation_required');

    let consent = null;
    try {
      consent = await readConsent({ service, review });
    } catch {
      consent = null;
    }
    let observation = null;
    try {
      observation = await readObservation({ service, review, receipt: activation.receipt });
    } catch {
      observation = null;
    }

    const receiptDigest = digestOf(activation.receipt);
    const bindingProblem = !belongsToReview(consent, review) ? 'promotion_consent_mismatch'
      : !belongsToReview(observation, review) || observation.receiptDigest !== receiptDigest
        ? 'promotion_observation_mismatch' : null;
    if (bindingProblem) {
      states.set(service, 'applied');
      const problems = Object.freeze([bindingProblem]);
      details.set(service, { problems, checkedAt: nowSeconds() });
      return Object.freeze({ promoted: false, reason: bindingProblem,
        verdict: Object.freeze({ ok: false, problems }) });
    }

    // Built only from the trusted records, bound to the applied receipt. The
    // gate validates the consent shape and timing, the observation freshness,
    // the claims and the correlation; nothing here can be asserted by the
    // caller of promote.
    const evidence = {
      v: EXISTING_EVIDENCE_VERSION,
      service: observation.service,
      jobId: observation.jobId,
      githubUserId: observation.githubUserId,
      cloudflareAccountId: observation.cloudflareAccountId,
      liveProvider: observation.liveProvider === true,
      source: EXISTING_EVIDENCE_SOURCE,
      consented: consent,
      observedAt: observation.observedAt,
      reviewDigest: observation.reviewDigest,
      receiptDigest: observation.receiptDigest,
      claims: observation.claims,
      correlation: observation.correlation
    };

    const verdict = verifyExistingLiveEvidence({ service, review, evidence, activation });
    if (!verdict.ok) {
      states.set(service, 'applied');
      details.set(service, { problems: verdict.problems, checkedAt: nowSeconds() });
      return Object.freeze({
        promoted: false,
        reason: verdict.problems[0] ?? 'evidence_not_verified',
        verdict
      });
    }
    states.set(service, 'live');
    details.set(service, {
      reviewDigest: review.reviewDigest,
      receiptDigest: verdict.receiptDigest,
      claims: verdict.grantedClaims,
      promotedAt: nowSeconds(),
      releaseMatrixGoverns: true
    });
    history.push({ service, state: 'live', at: nowSeconds() });
    return Object.freeze({
      promoted: true,
      service,
      state: 'live',
      claims: verdict.grantedClaims,
      verdict,
      note: 'Promotion is a product decision. Availability still follows ' +
        'distribution/release-matrix.json.'
    });
  }

  return Object.freeze({
    v: 1,
    status,
    plan,
    begin,
    record,
    promote,
    history: () => Object.freeze([...history])
  });
}
