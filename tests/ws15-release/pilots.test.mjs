// WS15 — pilot ledger tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_SCOPES,
  PILOT_KIND,
  assertPilotAccepted,
  assertRedacted,
  createPilotRegistry,
  pilotDigest,
  pilotSummary,
  recordPilot,
  reviewPilot
} from '../../onboarding/ws15-release/index.mjs';
import {
  acceptance,
  disposablePilot,
  independentPilot,
  rehearsalPilot
} from './support.mjs';

function refuses(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code, 'expected ' + code + ', got ' + error.code + ': ' + error.message);
    return true;
  });
}

test('a consented disposable pilot validates, freezes and keeps a stable digest', () => {
  const pilot = disposablePilot();
  assert.equal(pilot.kind, PILOT_KIND);
  assert.equal(pilot.source, 'owner_disposable');
  assert.deepEqual(pilot.consent.scopes, [...CONSENT_SCOPES].sort());
  assert.ok(Object.isFrozen(pilot));
  assert.ok(Object.isFrozen(pilot.consent));
  assert.match(pilotDigest(pilot), /^[a-f0-9]{64}$/);
  assert.equal(pilotDigest(pilot), pilotDigest(disposablePilot()));
});

test('a pilot needs all consent scopes, recorded before the run starts', () => {
  refuses(() => disposablePilot({ consent: { scopes: ['pilot_activation'] } }),
    'consent_scope_missing');
  refuses(() => disposablePilot({ consent: { grantedAt: '2026-12-01T11:00:00.000Z' } }),
    'consent_after_start');
  refuses(() => disposablePilot({ consent: { exactArtifact: false } }),
    'consent_artifact_missing');
  refuses(() => disposablePilot({ consent: { providerCostsAcknowledged: false } }),
    'consent_costs_missing');
});

test('the owner disposable run needs throwaway-resource consent and stays non-independent', () => {
  refuses(() => disposablePilot({ consent: { disposableData: false } }),
    'consent_disposable_missing');
  refuses(() => disposablePilot({
    attestation: { participant: 'independent_customer', independentOfOwner: true }
  }), 'pilot_source_mismatch');
});

test('an independent customer pilot must attest independence', () => {
  refuses(() => independentPilot({
    attestation: { participant: 'independent_customer', independentOfOwner: false }
  }), 'pilot_source_mismatch');
  refuses(() => independentPilot({
    attestation: { participant: 'owner', independentOfOwner: false }
  }), 'pilot_source_mismatch');
});

test('a completed pilot must end at a verified live state', () => {
  refuses(() => disposablePilot({ verifiedLive: false }), 'pilot_not_verified_live');
});

test('redaction refuses contact details, URLs, credentials and opaque identifiers', () => {
  refuses(() => disposablePilot({ notes: 'Contact me at owner@example.com' }),
    'record_not_redacted');
  refuses(() => disposablePilot({ notes: 'See https://example.test/run' }),
    'record_not_redacted');
  refuses(() => disposablePilot({ notes: 'token: ghp_abcdefgh12345678' }),
    'record_not_redacted');
  refuses(() => disposablePilot({
    evidence: [{ kind: 'note', text: 'Authorization: Bearer abcdefghijklmnop' }]
  }), 'record_not_redacted');
  refuses(() => disposablePilot({
    evidence: [{ kind: 'note', text: 'a'.repeat(60) + 'Zz9' }]
  }), 'record_not_redacted');
});

test('redaction refuses copied account ids, UUIDs, token shapes, domains and phone numbers', () => {
  // A 32-hex Cloudflare account or zone id is shorter than the old 40-hex rule.
  refuses(() => disposablePilot({
    notes: 'Account 0123456789abcdef0123456789abcdef'
  }), 'record_not_redacted');
  // A UUID is a D1 database id shape.
  refuses(() => disposablePilot({
    notes: 'Database 123e4567-e89b-12d3-a456-426614174000'
  }), 'record_not_redacted');
  // A long token may use underscores and hyphens, not only base64 characters.
  refuses(() => disposablePilot({
    notes: 'Token abcdEFGH_ijkl-MNOP_qrst-UVWXyz01_2345678901'
  }), 'record_not_redacted');
  // A bare owner domain is a contact detail even without a scheme.
  refuses(() => disposablePilot({ notes: 'Visit acme-plumbing.com' }),
    'record_not_redacted');
  refuses(() => disposablePilot({ notes: 'Call me on 555-123-4567' }),
    'record_not_redacted');
  refuses(() => disposablePilot({ notes: 'Call +1 555 123 4567' }),
    'record_not_redacted');

  // The only exemption is the deliberate binding digest under a digest key.
  assert.doesNotThrow(() => assertRedacted({ pilotDigest: 'a'.repeat(64) }));
  refuses(() => assertRedacted({ note: 'a'.repeat(64) }), 'record_not_redacted');
});

test('evidence is a closed vocabulary with no duplicate observation', () => {
  refuses(() => disposablePilot({
    evidence: [
      { kind: 'count', name: 'secret_prompts', value: 0 },
      { kind: 'count', name: 'secret_prompts', value: 0 }
    ]
  }), 'duplicate_evidence');
  refuses(() => disposablePilot({
    evidence: [{ kind: 'observation', name: 'secret_prompts', value: 0 }]
  }), 'invalid_evidence');
});

test('a rehearsal is reported but never counted as a pilot', () => {
  const rehearsal = rehearsalPilot();
  const summary = pilotSummary([rehearsal], 'domain');
  assert.equal(summary.disposable.status, 'rehearsed');
  assert.equal(summary.disposable.countsTowardRelease, false);
  assert.equal(summary.independent.status, 'rehearsed');
  const review = acceptance(rehearsal);
  refuses(() => assertPilotAccepted(rehearsal, review), 'pilot_is_rehearsal');
});

test('an owner run never becomes independent acceptance', () => {
  const owner = disposablePilot();
  const review = acceptance(owner);
  refuses(() => assertPilotAccepted(owner, review), 'pilot_not_independent');
});

test('acceptance requires the exact observations and the orchestration reviewer', () => {
  const pilot = independentPilot();
  const review = acceptance(pilot);
  assert.equal(assertPilotAccepted(pilot, review), true);

  refuses(() => reviewPilot({
    pilot,
    decision: 'approved',
    reviewer: { role: 'implementer', independent: true },
    decidedAt: '2026-12-02T12:00:00.000Z',
    rationale: 'The implementer approves their own pilot record.'
  }), 'review_role_not_allowed');

  refuses(() => reviewPilot({
    pilot,
    decision: 'approved',
    reviewer: { role: 'orchestration', independent: false },
    decidedAt: '2026-12-02T12:00:00.000Z',
    rationale: 'The reviewer does not attest independence from the participant.'
  }), 'reviewer_not_independent');

  refuses(() => reviewPilot({
    pilot,
    decision: 'approved',
    reviewer: { role: 'orchestration', independent: true },
    decidedAt: '2026-12-01T09:00:00.000Z',
    rationale: 'Reviewed before the pilot completed its own run.'
  }), 'review_before_completion');
});

test('an acceptance is bound to one exact pilot record', () => {
  const pilot = independentPilot();
  const review = acceptance(pilot);
  const edited = independentPilot({ completedAt: '2026-12-01T10:05:00.000Z' });
  refuses(() => assertPilotAccepted(edited, review), 'acceptance_binding_mismatch');
});

test('an accepted pilot cannot omit a secret, identifier or data-entry observation', () => {
  const missing = independentPilot({
    evidence: [
      { kind: 'status', name: 'verification_state', value: 'live_verified' },
      { kind: 'check', name: 'publication_verified', ok: true }
    ]
  });
  refuses(() => assertPilotAccepted(missing, acceptance(missing)), 'pilot_evidence_missing');

  const secret = independentPilot({
    evidence: [
      { kind: 'status', name: 'verification_state', value: 'live_verified' },
      { kind: 'check', name: 'publication_verified', ok: true },
      { kind: 'count', name: 'secret_prompts', value: 1 },
      { kind: 'count', name: 'copied_identifiers', value: 0 },
      { kind: 'count', name: 'duplicate_facts', value: 0 },
      { kind: 'check', name: 'provider_costs_acknowledged', ok: true },
      { kind: 'count', name: 'owner_active_ms', value: 240000 },
      { kind: 'count', name: 'provider_time_ms', value: 60000 }
    ]
  });
  refuses(() => assertPilotAccepted(secret, acceptance(secret)), 'pilot_evidence_failed');
});

test('a completed live independent pilot is not acceptance until it is reviewed', () => {
  const pilot = independentPilot();
  const summary = pilotSummary([pilot], 'domain');
  assert.equal(summary.independent.status, 'completed_pending_review');
  assert.equal(summary.independent.accepted, false);
  const review = acceptance(pilot);
  const accepted = pilotSummary([pilot], 'domain', [review]);
  assert.equal(accepted.independent.status, 'accepted');
  assert.equal(accepted.independent.accepted, true);
  assert.equal(accepted.measured.ownerActiveMs, 240000);
});

test('the registry refuses a duplicated pilot record', () => {
  const pilot = disposablePilot();
  refuses(() => createPilotRegistry([pilot, pilot]), 'duplicate_pilot');
  const registry = createPilotRegistry([pilot]);
  assert.equal(registry.counts.total, 1);
  assert.equal(registry.forService('domain').length, 1);
  assert.equal(registry.forService('forms').length, 0);
});
