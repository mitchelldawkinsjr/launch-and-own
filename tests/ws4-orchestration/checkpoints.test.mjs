// Redacted job checkpoints (WS4).
//
// The checkpoint is the only job state this workstream persists, and these
// tests attack it: exact keys, honest lifecycle transitions, expiry, and the
// redaction proof (a URL or credential-shaped field can never reach storage).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  advanceCheckpoint,
  assertCheckpointRedacted,
  isJobId,
  newCheckpoint,
  stepStateFor,
  validateCheckpoint
} from '../../onboarding/ws4-orchestration/index.mjs';
import { manifestDigest } from '../../src/ws2-provisioning/index.mjs';
import { FENCE, NOW, makeManifest } from '../fixtures/ws2-provisioning/scenario.mjs';

const JOB_ID = 'ws4-checkpoint-job';

function throwsCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

function baseCheckpoint(overrides = {}) {
  const manifest = makeManifest('zip_launch');
  return newCheckpoint({
    jobId: JOB_ID,
    service: 'zip_launch',
    decision: 'provision',
    fence: FENCE,
    manifest,
    capabilityDigest: 'a'.repeat(64),
    issuedAt: NOW,
    ...overrides
  });
}

test('a new checkpoint is redacted by construction', () => {
  const manifest = makeManifest('zip_launch');
  const checkpoint = newCheckpoint({
    jobId: JOB_ID, service: 'zip_launch', decision: 'provision',
    fence: FENCE, manifest, capabilityDigest: 'a'.repeat(64), issuedAt: NOW
  });
  assert.equal(checkpoint.v, 1);
  assert.equal(checkpoint.kind, 'launch-and-own-provisioning-job-checkpoint');
  assert.equal(checkpoint.manifestDigest, manifestDigest(manifest));
  assert.equal(checkpoint.siteId, 'site_willow');
  // It records digests and ids, never the manifest, params or fence itself.
  assert.equal('fence' in checkpoint, false);
  assert.equal('manifest' in checkpoint, false);
  assert.equal(assertCheckpointRedacted(checkpoint), true);
  assert.deepEqual(Object.keys(checkpoint.steps), []);
});

test('checkpoint ids are shape-checked', () => {
  assert.equal(isJobId('ws4-checkpoint-job'), true);
  assert.equal(isJobId('X'), false);
  assert.equal(isJobId(''), false);
  assert.equal(isJobId('a'.repeat(200)), false);
  throwsCode(() => baseCheckpoint({ jobId: 'nope' }), 'invalid_checkpoint');
});

test('a checkpoint with an unknown field is refused', () => {
  const checkpoint = baseCheckpoint();
  throwsCode(() => validateCheckpoint({ ...checkpoint, manifest: makeManifest('zip_launch') }),
    'invalid_checkpoint');
  throwsCode(() => validateCheckpoint({ ...checkpoint, surprise: 1 }), 'invalid_checkpoint');
});

test('a checkpoint smuggling a provider URL or credential field is refused before storage', () => {
  const checkpoint = baseCheckpoint();
  // The value scan: a provider URL never reaches storage.
  throwsCode(() => assertCheckpointRedacted({
    ...checkpoint, lastCode: 'https://api.github.com/repositories'
  }), 'manifest_provider_call_forbidden');
  // The exact-key guard: an unknown field is refused outright, so a
  // credential-shaped field cannot even be named on a checkpoint.
  throwsCode(() => assertCheckpointRedacted({
    ...checkpoint, apiToken: 'ghp_abcdefghijklmnopqrstuvwxyz'
  }), 'invalid_checkpoint');
});

test('session facts and consent digests are exact-key validated', () => {
  const checkpoint = baseCheckpoint();
  throwsCode(() => validateCheckpoint({
    ...checkpoint, sessionFacts: { epoch: 1 }
  }), 'invalid_checkpoint');
  throwsCode(() => validateCheckpoint({
    ...checkpoint, sessionFacts: { epoch: 1, sessionHash: 'not-hex' }
  }), 'invalid_checkpoint');
  throwsCode(() => validateCheckpoint({
    ...checkpoint, consentDigests: { scope: 'a'.repeat(64) }
  }), 'invalid_checkpoint');
});

test('steps carry operational state only, with attempt invariants', () => {
  const checkpoint = baseCheckpoint();
  const step = stepStateFor('repository', 'github.repository.create', 'applied', 1, 'ws4-abc123def456');
  assert.deepEqual(Object.keys(step).sort(), ['attempt', 'operationId', 'receiptId', 'resourceKey', 'state']);
  throwsCode(() => stepStateFor('repository', 'github.repository.create', 'applied', 0),
    'invalid_checkpoint');
  throwsCode(() => validateCheckpoint({ ...checkpoint, steps: [
    stepStateFor('repository', 'github.repository.create', 'applied', 1, 'ws4-abc123def456'),
    stepStateFor('repository', 'github.files.commit', 'pending', 0, null)
  ] }), 'invalid_checkpoint');
  throwsCode(() => validateCheckpoint({ ...checkpoint, steps: [
    // Hand-crafted, bypassing stepStateFor: a mid-flight step that never
    // recorded an attempt is not honest operational state.
    { resourceKey: 'repository', operationId: 'github.repository.create', state: 'applying', attempt: 0, receiptId: null }
  ] }), 'invalid_checkpoint');
  // A mid-flight step with a real attempt is valid operational state.
  const applying = validateCheckpoint({ ...checkpoint, steps: [
    stepStateFor('repository', 'github.repository.create', 'applying', 1, 'ws4-abc123def456')
  ] });
  assert.equal(applying.steps[0].state, 'applying');
});

test('phases move only through WS2-checked transitions', () => {
  const checkpoint = baseCheckpoint();
  const ready = advanceCheckpoint(checkpoint, { to: 'preflight_ready', now: NOW + 1 });
  assert.equal(ready.phase, 'preflight_ready');
  assert.equal(ready.updatedAt, NOW + 1);
  throwsCode(() => advanceCheckpoint(checkpoint, { to: 'live', now: NOW + 1 }), 'invalid_transition');
  throwsCode(() => advanceCheckpoint(checkpoint, { to: 'nonsense', now: NOW + 1 }), 'unknown_state');
});

test('an expired checkpoint refuses to move', () => {
  const checkpoint = baseCheckpoint({ ttlSeconds: 60 });
  assert.equal(checkpoint.expiresAt, NOW + 60);
  throwsCode(() => advanceCheckpoint(checkpoint, { to: 'preflight_ready', now: NOW + 60 }),
    'checkpoint_expired');
});

test('an authorized checkpoint records its consent digests', () => {
  const checkpoint = baseCheckpoint();
  // A checkpoint that claims an execution without recorded consent digests
  // never validates.
  throwsCode(() => validateCheckpoint({ ...checkpoint, executionId: 'f'.repeat(32) }),
    'invalid_checkpoint');
  const authorized = advanceCheckpoint(advanceCheckpoint(checkpoint, {
    to: 'preflight_ready', now: NOW + 1
  }), {
    to: 'awaiting_approval', now: NOW + 2,
    consentDigests: { scope: '1'.repeat(64), cost: '2'.repeat(64), privacy: '3'.repeat(64) },
    planDigest: '4'.repeat(64)
  });
  assert.equal(authorized.consentDigests.scope, '1'.repeat(64));
  const withExecution = advanceCheckpoint(authorized, {
    to: 'approved', now: NOW + 3, executionId: 'f'.repeat(32)
  });
  assert.equal(withExecution.executionId, 'f'.repeat(32));
  assert.equal(assertCheckpointRedacted(withExecution), true);
});
