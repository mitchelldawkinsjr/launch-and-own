// Lifecycle states for a provisioning operation.
//
// The owner-observable states are the ones WS1 asked for:
//   queued -> provisioning -> pending_deployment -> live | failed | needs_reauthorization
// The full machine adds the pre-approval review states, update and uninstall.
// Every transition is checked; an unknown or skipped transition is an error, not
// a silent state assignment.

import { fail } from './errors.mjs';

export const LIFECYCLE_VERSION = 1;

export const LIFECYCLE_STATES = Object.freeze([
  'draft',
  'preflight_ready',
  'awaiting_approval',
  'approved',
  'queued',
  'provisioning',
  'pending_deployment',
  'live',
  'updating',
  'failed',
  'needs_reauthorization',
  'reconciling',
  'uninstalling',
  'uninstalled',
  'cancelled',
  'expired'
]);

export const OWNER_OBSERVABLE_STATES = Object.freeze([
  'queued',
  'provisioning',
  'pending_deployment',
  'live',
  'failed',
  'needs_reauthorization',
  'reconciling',
  'uninstalling',
  'uninstalled'
]);

export const TERMINAL_STATES = Object.freeze(['uninstalled', 'cancelled', 'expired']);

export const TRANSITIONS = Object.freeze({
  draft: Object.freeze(['preflight_ready', 'cancelled', 'expired']),
  preflight_ready: Object.freeze(['awaiting_approval', 'draft', 'cancelled', 'expired']),
  awaiting_approval: Object.freeze(['approved', 'draft', 'cancelled', 'expired']),
  approved: Object.freeze(['queued', 'cancelled']),
  queued: Object.freeze(['provisioning', 'failed', 'needs_reauthorization', 'cancelled']),
  provisioning: Object.freeze(['pending_deployment', 'live', 'failed', 'needs_reauthorization', 'reconciling']),
  pending_deployment: Object.freeze(['live', 'failed', 'needs_reauthorization', 'reconciling']),
  live: Object.freeze(['updating', 'uninstalling', 'needs_reauthorization']),
  updating: Object.freeze(['provisioning', 'live', 'failed', 'needs_reauthorization', 'reconciling']),
  failed: Object.freeze(['queued', 'provisioning', 'needs_reauthorization', 'reconciling', 'uninstalling']),
  needs_reauthorization: Object.freeze(['awaiting_approval', 'failed', 'uninstalling']),
  reconciling: Object.freeze([
    'queued', 'provisioning', 'pending_deployment', 'live', 'failed', 'needs_reauthorization'
  ]),
  uninstalling: Object.freeze(['uninstalled', 'failed', 'needs_reauthorization', 'reconciling']),
  uninstalled: Object.freeze([]),
  cancelled: Object.freeze([]),
  expired: Object.freeze([])
});

export const EVENTS = Object.freeze({
  preflight_ready: 'preflight_ready',
  request_approval: 'awaiting_approval',
  approve: 'approved',
  enqueue: 'queued',
  start: 'provisioning',
  deployed: 'pending_deployment',
  verified: 'live',
  update: 'updating',
  fail: 'failed',
  require_reauthorization: 'needs_reauthorization',
  reconcile: 'reconciling',
  uninstall: 'uninstalling',
  uninstalled: 'uninstalled',
  cancel: 'cancelled',
  expire: 'expired'
});

export const RESOURCE_STATES = Object.freeze([
  'pending', 'applying', 'applied', 'reused', 'updating',
  'failed', 'unknown', 'deleting', 'deleted', 'retained', 'skipped',
  'manual', 'cascade', 'partial'
]);

export const RESOURCE_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['applying', 'retained', 'skipped', 'manual', 'cascade']),
  applying: Object.freeze(['applied', 'reused', 'failed', 'unknown']),
  applied: Object.freeze(['updating', 'deleting', 'retained']),
  reused: Object.freeze(['applied', 'updating', 'deleting', 'retained']),
  updating: Object.freeze(['applied', 'failed', 'unknown']),
  failed: Object.freeze(['applying', 'skipped']),
  unknown: Object.freeze(['applying', 'applied', 'failed', 'deleting']),
  deleting: Object.freeze(['deleted', 'failed', 'unknown']),
  deleted: Object.freeze([]),
  retained: Object.freeze([]),
  skipped: Object.freeze([]),
  manual: Object.freeze([]),
  cascade: Object.freeze([]),
  partial: Object.freeze(['applying', 'failed', 'unknown', 'deleting'])
});

export function isLifecycleState(state) {
  return LIFECYCLE_STATES.includes(state);
}

export function canTransition(from, to) {
  return Boolean(TRANSITIONS[from]) && TRANSITIONS[from].includes(to);
}

export function assertTransition(from, to) {
  if (!isLifecycleState(from)) fail('unknown_state', 'Unknown lifecycle state: ' + String(from));
  if (!isLifecycleState(to)) fail('unknown_state', 'Unknown lifecycle target: ' + String(to));
  if (!canTransition(from, to)) {
    fail('invalid_transition', 'Cannot move provisioning from ' + from + ' to ' + to,
      { from, to, allowed: TRANSITIONS[from] });
  }
  return to;
}

export function transition(from, to) {
  return assertTransition(from, to);
}

export function applyEvent(from, event) {
  const to = EVENTS[event];
  if (!to) fail('unknown_event', 'Unknown lifecycle event: ' + String(event));
  return assertTransition(from, to);
}

export function isTerminal(state) {
  return TERMINAL_STATES.includes(state);
}

export function isActive(state) {
  return isLifecycleState(state) && !isTerminal(state);
}

export function isOwnerObservable(state) {
  return OWNER_OBSERVABLE_STATES.includes(state);
}

export function initialState() {
  return 'draft';
}

export function canTransitionResource(from, to) {
  return Boolean(RESOURCE_TRANSITIONS[from]) && RESOURCE_TRANSITIONS[from].includes(to);
}

export function assertResourceTransition(from, to) {
  if (!RESOURCE_STATES.includes(from)) fail('unknown_resource_state', 'Unknown resource state: ' + from);
  if (!RESOURCE_STATES.includes(to)) fail('unknown_resource_state', 'Unknown resource target: ' + to);
  if (!canTransitionResource(from, to)) {
    fail('invalid_resource_transition', 'Cannot move resource from ' + from + ' to ' + to,
      { from, to, allowed: RESOURCE_TRANSITIONS[from] });
  }
  return to;
}

export function summarizeLifecycle(state) {
  if (!isLifecycleState(state)) fail('unknown_state', 'Unknown lifecycle state: ' + String(state));
  return Object.freeze({
    state,
    terminal: isTerminal(state),
    active: isActive(state),
    ownerObservable: isOwnerObservable(state),
    next: TRANSITIONS[state]
  });
}
