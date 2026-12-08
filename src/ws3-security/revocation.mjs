// Revocation contract.
//
// Sign-out deletes the local session before it tries any provider call. A
// provider outage cannot leave the browser cookie or a job runner usable, and a
// failed provider revocation is reported as unconfirmed rather than silently
// claimed as complete.
//
// The receipt is evidence, not a promise: `fullyRevoked` is true only when the
// local session is gone and every connected provider grant was independently
// revoked (or was never connected).

import { deepFreeze, digestOf, isDigest } from '../ws2-provisioning/canonical.mjs';
import { fail } from './errors.mjs';

export const REVOCATION_VERSION = 1;
export const REVOCATION_PLAN_KIND = 'launch-and-own-revocation-plan';
export const REVOCATION_RECEIPT_KIND = 'launch-and-own-revocation-receipt';

const SESSION_HASH = /^[a-f0-9]{64}$/i;
const PROVIDERS = new Set(['github', 'cloudflare']);
const LOCAL_OUTCOMES = new Set(['done']);
// A provider in the plan was connected when sign-out started. It is either
// revoked or unconfirmed; "not connected" needs separate verified absence,
// which this receipt does not claim to provide.
const PROVIDER_OUTCOMES = new Set(['revoked', 'unconfirmed']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function reject(code, detail) {
  return deepFreeze({ ok: false, code, detail: detail ?? null });
}

export function planRevocation({
  session,
  grants = {},
  openAttempts = 0,
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_revocation_time', 'now must be an epoch second');
  if (!isPlainObject(session) || typeof session.hash !== 'string' || !SESSION_HASH.test(session.hash)) {
    fail('invalid_revocation_session', 'A session hash is required');
  }
  if (!Number.isSafeInteger(openAttempts) || openAttempts < 0) {
    fail('invalid_revocation_attempts', 'openAttempts must be a non-negative integer');
  }
  const connected = {
    github: grants.github === true || session.githubConnected === true,
    cloudflare: grants.cloudflare === true || session.cloudflareConnected === true
  };

  const steps = [
    step('delete-local-session', 1, 'local', 'Delete the session row before any provider call.'),
    step('clear-session-cookies', 2, 'local', 'Clear __Host-esp_session and the login-flow cookie.'),
    step('invalidate-authorization-epoch', 3, 'local',
      'Increment or discard the epoch so queued jobs and option executions fail closed.'),
    step('delete-pending-flows', 4, 'local', 'Delete unconsumed OAuth flow state for this session.')
  ];
  let order = 5;
  if (openAttempts > 0) {
    steps.push(step('fence-open-attempts', order++, 'local',
      'Mark open provider attempts as fenced; never retry them with a revoked grant.'));
  }
  if (connected.github) {
    steps.push(step('revoke-github-grant', order++, 'provider',
      'Revoke the GitHub user grant with the confidential client credential.', 'github'));
  }
  if (connected.cloudflare) {
    steps.push(step('revoke-cloudflare-token', order++, 'provider',
      'Revoke the Cloudflare access token with the confidential client credential.', 'cloudflare'));
  }
  steps.push(step('record-revocation-receipt', order, 'local',
    'Store the local/provider outcomes without token or response material.'));

  const payload = {
    v: REVOCATION_VERSION,
    kind: REVOCATION_PLAN_KIND,
    sessionHash: session.hash,
    ownerId: Number.isSafeInteger(session.ownerId) ? session.ownerId : null,
    providers: [...(connected.github ? ['github'] : []), ...(connected.cloudflare ? ['cloudflare'] : [])],
    openAttempts,
    localFirst: true,
    steps,
    requiredStepIds: steps.map(item => item.id),
    issuedAt: now
  };
  return deepFreeze({ ...payload, planDigest: digestOf(payload) });
}

function step(id, order, kind, instruction, provider = null) {
  return Object.freeze({ id, order, kind, provider, required: true, instruction });
}

export function buildRevocationReceipt({ plan, steps, finishedAt = Math.floor(Date.now() / 1000) } = {}) {
  if (!plan || plan.kind !== REVOCATION_PLAN_KIND || typeof plan.planDigest !== 'string') {
    fail('invalid_revocation_plan', 'A revocation plan is required');
  }
  if (!Number.isSafeInteger(finishedAt) || finishedAt < plan.issuedAt) {
    fail('invalid_revocation_time', 'finishedAt must be at or after the plan was issued');
  }
  if (!Array.isArray(steps) || steps.length === 0) {
    fail('invalid_revocation_receipt', 'A receipt needs at least one step outcome');
  }
  const allowed = new Map(plan.steps.map(item => [item.id, item]));
  const seen = new Set();
  const normalized = [];
  for (const item of steps) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.outcome !== 'string') {
      fail('invalid_revocation_receipt', 'Every receipt step needs an id and outcome');
    }
    const planned = allowed.get(item.id);
    if (!planned) fail('revocation_step_unexpected', item.id);
    if (seen.has(item.id)) fail('revocation_step_duplicate', item.id);
    seen.add(item.id);
    if (planned.kind === 'local' && !LOCAL_OUTCOMES.has(item.outcome)) {
      fail('revocation_local_incomplete', item.id + ': ' + item.outcome);
    }
    if (planned.kind === 'provider' && !PROVIDER_OUTCOMES.has(item.outcome)) {
      fail('revocation_provider_outcome_invalid', item.id + ': ' + item.outcome);
    }
    normalized.push(Object.freeze({ id: item.id, outcome: item.outcome }));
  }
  for (const item of plan.steps) {
    if (!seen.has(item.id)) fail('revocation_step_missing', item.id);
  }
  if (normalized.map(item => item.id).join(',') !== plan.steps.map(item => item.id).join(',')) {
    fail('revocation_order_invalid',
      'Local session deletion, epoch invalidation, flow deletion and attempt fencing must precede provider calls');
  }
  const payload = {
    v: REVOCATION_VERSION,
    kind: REVOCATION_RECEIPT_KIND,
    planDigest: plan.planDigest,
    sessionHash: plan.sessionHash,
    steps: normalized,
    finishedAt
  };
  return deepFreeze({ ...payload, receiptDigest: digestOf(payload) });
}

export function verifyRevocationReceipt({ plan, receipt } = {}) {
  if (!plan || plan.kind !== REVOCATION_PLAN_KIND) return reject('invalid_revocation_plan');
  if (!receipt || receipt.v !== REVOCATION_VERSION || receipt.kind !== REVOCATION_RECEIPT_KIND) {
    return reject('invalid_revocation_receipt');
  }
  if (receipt.sessionHash !== plan.sessionHash) {
    return reject('revocation_session_mismatch', 'The receipt belongs to another session');
  }
  if (receipt.planDigest !== plan.planDigest) {
    return reject('revocation_plan_mismatch', 'The receipt belongs to another revocation plan');
  }
  const { receiptDigest, ...envelope } = receipt;
  if (!isDigest(receiptDigest) || digestOf(envelope) !== receiptDigest) {
    return reject('invalid_revocation_receipt', 'The revocation receipt was modified');
  }
  if (!Array.isArray(receipt.steps)) return reject('invalid_revocation_receipt', 'Receipt steps are missing');
  if (!Number.isSafeInteger(receipt.finishedAt) || receipt.finishedAt < plan.issuedAt) {
    return reject('invalid_revocation_time');
  }

  const planned = new Map(plan.steps.map(item => [item.id, item]));
  const seen = new Map();
  for (const item of receipt.steps) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.outcome !== 'string') {
      return reject('invalid_revocation_receipt', 'Every receipt step needs an id and outcome');
    }
    if (!planned.has(item.id)) return reject('revocation_step_unexpected', item.id);
    if (seen.has(item.id)) return reject('revocation_step_duplicate', item.id);
    seen.set(item.id, item);
  }
  if (receipt.steps.map(item => item.id).join(',') !== plan.steps.map(item => item.id).join(',')) {
    return reject('revocation_order_invalid',
      'Local deletion, epoch invalidation, flow deletion and attempt fencing must precede provider calls');
  }

  const providerOutcomes = {};
  for (const item of plan.steps) {
    const recorded = seen.get(item.id);
    if (!recorded) return reject('revocation_step_missing', item.id);
    if (item.kind === 'local' && !LOCAL_OUTCOMES.has(recorded.outcome)) {
      return reject('revocation_local_incomplete', item.id + ': ' + recorded.outcome);
    }
    if (item.kind === 'provider') {
      if (!PROVIDER_OUTCOMES.has(recorded.outcome)) {
        return reject('revocation_provider_outcome_invalid', item.id + ': ' + recorded.outcome);
      }
      providerOutcomes[item.provider] = recorded.outcome;
    }
  }

  const unconfirmed = Object.entries(providerOutcomes)
    .filter(([, outcome]) => outcome === 'unconfirmed')
    .map(([provider]) => provider);
  const localComplete = plan.steps
    .filter(item => item.kind === 'local')
    .every(item => LOCAL_OUTCOMES.has(seen.get(item.id)?.outcome));
  const fullyRevoked = localComplete && unconfirmed.length === 0;
  return deepFreeze({
    ok: true,
    sessionHash: plan.sessionHash,
    localComplete,
    providers: providerOutcomes,
    unconfirmed,
    fullyRevoked,
    codes: fullyRevoked ? [] : ['revocation_unconfirmed'],
    finishedAt: receipt.finishedAt
  });
}

export function assertFullyRevoked(result) {
  if (!result || result.ok !== true) {
    fail('invalid_revocation_receipt', 'A valid revocation receipt is required');
  }
  if (!result.fullyRevoked) {
    fail('revocation_unconfirmed',
      'Local sign-out completed but a provider revocation was not confirmed',
      { unconfirmed: result.unconfirmed });
  }
  return true;
}

export function assertCredentialNotRevoked({
  revokedAt = null, now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!Number.isSafeInteger(now) || now < 1) fail('invalid_revocation_time', 'now must be an epoch second');
  if (revokedAt === null || revokedAt === undefined) return true;
  if (!Number.isSafeInteger(revokedAt) || revokedAt < 1) {
    fail('invalid_revocation_time', 'revokedAt must be an epoch second');
  }
  if (revokedAt <= now) {
    fail('credential_revoked', 'The credential was revoked at ' + revokedAt, { revokedAt });
  }
  return true;
}

export function revocationSummary(plan) {
  if (!plan || plan.kind !== REVOCATION_PLAN_KIND) {
    fail('invalid_revocation_plan', 'A revocation plan is required');
  }
  return deepFreeze({
    v: REVOCATION_VERSION,
    kind: 'launch-and-own-revocation-summary',
    sessionHash: plan.sessionHash,
    planDigest: plan.planDigest,
    providers: plan.providers,
    localSteps: plan.steps.filter(item => item.kind === 'local').map(item => item.id),
    providerSteps: plan.steps.filter(item => item.kind === 'provider').map(item => ({
      provider: item.provider,
      step: item.id
    })),
    localFirst: plan.localFirst
  });
}

export function validateRevocationProviders(providers = []) {
  if (!Array.isArray(providers)) fail('invalid_revocation_plan', 'providers must be an array');
  for (const provider of providers) {
    if (!PROVIDERS.has(provider)) fail('invalid_revocation_provider', 'Unknown provider ' + String(provider));
  }
  return true;
}
