// Incremental migration registry.
//
// A service is migrated, verified and promoted on its own. A blocked assistant
// (#165) or a failing email adapter must not stop the domain adapter from
// shipping, and only one service may be mid-migration at a time so a shared
// owner session never carries two half-applied resources.
import { ExistingAdapterError } from './errors.mjs';
import { WS8_SERVICE_IDS, findExistingService } from './catalog.mjs';
import { verifyExistingLiveEvidence } from './evidence.mjs';

const refuse = (code, details) => { throw new ExistingAdapterError(code, details); };
const nowSeconds = () => Math.floor(Date.now() / 1000);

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

export function createMigrationRegistry({ states: initial } = {}) {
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
    states.set(service, state);
    details.set(service, detail ?? details.get(service) ?? null);
    history.push({ service, state, at: nowSeconds() });
    return status(service);
  }

  /**
   * Promote one service only. The verdict is the only promotion authority: a
   * local proof, a merged pull request or an injected fake never qualifies.
   */
  function promote({ service, review, evidence, publication = null, activation = null } = {}) {
    if (!findExistingService(service)) refuse('unknown_existing_service');
    const current = states.get(service);
    if (current === 'live') return Object.freeze({ promoted: false, reason: 'already_live', ...status(service) });
    if (current !== 'applied' && current !== 'verified') refuse('migration_not_applied');

    const verdict = verifyExistingLiveEvidence({ service, review, evidence, publication });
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
