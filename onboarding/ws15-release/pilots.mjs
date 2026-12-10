// WS15 — consented pilot ledger.
//
// Two pilot kinds exist, in this order:
//
//   owner_disposable      the owner runs the service on throwaway resources
//                         they consent to delete. It is evidence the flow
//                         works; it is not customer acceptance.
//   independent_customer  a consenting customer who is not the owner runs it
//                         in their own accounts. Only a live, completed,
//                         accepted independent record can evidence
//                         independent acceptance.
//
// A rehearsal never counts, at either stage: `provenance: 'rehearsal'` records
// are kept for the report but `pilotSummary` marks them `rehearsed` and
// `assertPilotAccepted` refuses them. A completed pilot must have reached an
// explicitly verified live state.
//
// The record carries no participant identity. It carries consent scopes,
// attestations, timestamps, a closed evidence vocabulary and a digest. The
// acceptance is a separate record bound to that digest, so a pilot cannot
// accept itself.

import { SERVICE_IDS, digestOf } from '../../src/ws2-provisioning/index.mjs';
import { refuse } from './errors.mjs';
import {
  deepFreeze,
  exactKeys,
  isPlainObject,
  isoOrRefuse,
  oneOf,
  textOrRefuse,
  uniqueStrings
} from './guards.mjs';
import { assertRedacted, validateEvidence } from './redaction.mjs';
import {
  CONSENT_SCOPES,
  PILOT_ACCEPTANCE_KIND,
  PILOT_DECISIONS,
  PILOT_EVIDENCE,
  PILOT_EVIDENCE_EXPECTATIONS,
  PILOT_KIND,
  PILOT_OUTCOMES,
  PILOT_PARTICIPANTS,
  PILOT_PROVENANCE,
  PILOT_REGISTRY_KIND,
  PILOT_SOURCES,
  RELEASE_VERSION,
  REVIEWER_ROLES
} from './criteria.mjs';

const RECORD_KEYS = Object.freeze([
  'v', 'kind', 'service', 'source', 'provenance', 'consent', 'attestation',
  'outcome', 'verifiedLive', 'startedAt', 'completedAt', 'evidence'
]);
const RECORD_OPTIONAL_KEYS = Object.freeze(['notes']);

const CONSENT_KEYS = Object.freeze([
  'scopes', 'grantedAt', 'exactArtifact', 'providerCostsAcknowledged', 'disposableData'
]);
const ATTESTATION_KEYS = Object.freeze(['participant', 'consentRecorded', 'independentOfOwner']);

const ACCEPTANCE_KEYS = Object.freeze([
  'v', 'kind', 'pilotDigest', 'service', 'decision', 'reviewer', 'decidedAt', 'rationale'
]);
const REVIEWER_KEYS = Object.freeze(['role', 'independent']);

const DIGEST_PATTERN = /^[a-f0-9]{64}$/;
const MAX_PILOT_MS = 7 * 24 * 60 * 60 * 1000;

function ms(value, field) {
  isoOrRefuse(value, field);
  return Date.parse(value);
}

function validateConsent(consent, source) {
  if (!exactKeys(consent, CONSENT_KEYS)) {
    refuse('invalid_consent', 'A pilot consent carries its scopes, timestamp and acknowledgements');
  }
  uniqueStrings(consent.scopes, 'consent.scopes', { min: 1, max: CONSENT_SCOPES.length });
  if (consent.scopes.some(scope => !CONSENT_SCOPES.includes(scope))) {
    refuse('invalid_consent', 'A pilot consent names an unknown scope');
  }
  for (const scope of CONSENT_SCOPES) {
    if (!consent.scopes.includes(scope)) {
      refuse('consent_scope_missing', 'The pilot consent is missing ' + scope);
    }
  }
  isoOrRefuse(consent.grantedAt, 'consent.grantedAt');
  if (consent.exactArtifact !== true) {
    refuse('consent_artifact_missing', 'The participant must consent to the exact artifact they activate');
  }
  if (consent.providerCostsAcknowledged !== true) {
    refuse('consent_costs_missing', 'The participant must acknowledge the published provider costs and limits');
  }
  if (typeof consent.disposableData !== 'boolean') {
    refuse('invalid_consent', 'consent.disposableData must be explicit');
  }
  if (source === 'owner_disposable' && consent.disposableData !== true) {
    refuse('consent_disposable_missing',
      'A disposable pilot needs explicit consent to use and delete throwaway resources');
  }
  return Object.freeze({
    scopes: Object.freeze([...consent.scopes].sort()),
    grantedAt: consent.grantedAt,
    exactArtifact: true,
    providerCostsAcknowledged: true,
    disposableData: consent.disposableData
  });
}

function validateAttestation(attestation, source) {
  if (!exactKeys(attestation, ATTESTATION_KEYS)) {
    refuse('invalid_attestation', 'A pilot attestation names the participant and independence');
  }
  if (!oneOf(attestation.participant, PILOT_PARTICIPANTS)) {
    refuse('invalid_attestation', 'A pilot attestation names an unknown participant');
  }
  if (attestation.consentRecorded !== true) {
    refuse('consent_not_recorded', 'A pilot needs a recorded consent, not an assumed one');
  }
  if (typeof attestation.independentOfOwner !== 'boolean') {
    refuse('invalid_attestation', 'attestation.independentOfOwner must be explicit');
  }
  if (source === 'owner_disposable' &&
      (attestation.participant !== 'owner' || attestation.independentOfOwner !== false)) {
    refuse('pilot_source_mismatch', 'A disposable pilot is the owner\'s run and is not independent');
  }
  if (source === 'independent_customer' &&
      (attestation.participant !== 'independent_customer' || attestation.independentOfOwner !== true)) {
    refuse('pilot_source_mismatch',
      'An independent pilot is a consenting customer who is not the owner');
  }
  return Object.freeze({
    participant: attestation.participant,
    consentRecorded: true,
    independentOfOwner: attestation.independentOfOwner
  });
}

function validateEvidenceList(evidence) {
  if (!Array.isArray(evidence) || evidence.length < 1 || evidence.length > 32) {
    refuse('invalid_evidence', 'A pilot carries 1-32 structured observations');
  }
  const normalized = evidence.map(validateEvidence);
  const seen = new Set();
  for (const entry of normalized) {
    if (entry.kind === 'note') continue;
    const key = entry.kind + ':' + entry.name;
    if (seen.has(key)) {
      refuse('duplicate_evidence', 'A pilot reports ' + key + ' twice');
    }
    seen.add(key);
  }
  return Object.freeze(normalized);
}

/**
 * Validate and freeze one pilot record. Throws `ReleaseError` on a malformed,
 * unconsented, unverified or leaking record.
 */
export function recordPilot(input) {
  if (!exactKeys(input, RECORD_KEYS, RECORD_OPTIONAL_KEYS)) {
    refuse('invalid_pilot', 'A pilot record has unexpected or missing fields',
      { expected: [...RECORD_KEYS, ...RECORD_OPTIONAL_KEYS] });
  }
  if (input.v !== RELEASE_VERSION || input.kind !== PILOT_KIND) {
    refuse('invalid_pilot', 'Unsupported pilot record version or kind');
  }
  if (!oneOf(input.service, SERVICE_IDS)) {
    refuse('invalid_pilot', 'A pilot names a service the catalogue knows');
  }
  if (!oneOf(input.source, PILOT_SOURCES)) {
    refuse('invalid_pilot', 'A pilot names an unknown source');
  }
  if (!oneOf(input.provenance, PILOT_PROVENANCE)) {
    refuse('invalid_pilot', 'A pilot names an unknown provenance');
  }
  if (!oneOf(input.outcome, PILOT_OUTCOMES)) {
    refuse('invalid_pilot', 'A pilot names an unknown outcome');
  }
  if (typeof input.verifiedLive !== 'boolean') {
    refuse('invalid_pilot', 'A pilot states whether it reached a verified live state');
  }
  const started = ms(input.startedAt, 'startedAt');
  const completed = ms(input.completedAt, 'completedAt');
  if (completed < started || completed - started > MAX_PILOT_MS) {
    refuse('invalid_pilot_window', 'A pilot completion must follow its start within seven days');
  }
  const consent = validateConsent(input.consent, input.source);
  if (Date.parse(consent.grantedAt) > started) {
    refuse('consent_after_start', 'The pilot consent is recorded before the run starts');
  }
  const attestation = validateAttestation(input.attestation, input.source);
  if (input.outcome === 'completed' && input.verifiedLive !== true) {
    refuse('pilot_not_verified_live', 'A completed pilot must end at an explicitly verified live state');
  }
  const evidence = validateEvidenceList(input.evidence);

  const normalized = {
    v: RELEASE_VERSION,
    kind: PILOT_KIND,
    service: input.service,
    source: input.source,
    provenance: input.provenance,
    consent,
    attestation,
    outcome: input.outcome,
    verifiedLive: input.verifiedLive,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    evidence,
    ...(Object.hasOwn(input, 'notes')
      ? { notes: textOrRefuse(input.notes, 'notes', { min: 1, max: 300 }) }
      : {})
  };
  assertRedacted(normalized, '$pilot');
  return deepFreeze(normalized);
}

export function validatePilot(record) {
  return recordPilot(record);
}

export function pilotDigest(record) {
  const normalized = recordPilot(record);
  return digestOf(normalized);
}

function evidenceValue(evidence, kind, name) {
  const entry = evidence.find(item => item.kind === kind && item.name === name);
  return entry ?? null;
}

/**
 * The exact observations an accepted independent pilot must carry. The values
 * are checked too: a `secret_prompts` count must be zero, a publication check
 * must be true, and the run must report the verified live state.
 */
export function assertPilotEvidence(record) {
  const normalized = recordPilot(record);
  for (const [name, expectation] of Object.entries(PILOT_EVIDENCE_EXPECTATIONS)) {
    const entry = evidenceValue(normalized.evidence, expectation.kind, name);
    if (!entry) {
      refuse('pilot_evidence_missing', 'The accepted pilot has no ' + name + ' observation');
    }
    if (expectation.kind === 'count' && entry.value !== expectation.value) {
      refuse('pilot_evidence_failed', 'The pilot reports ' + name + ' = ' + entry.value);
    }
    if (expectation.kind === 'check' && entry.ok !== expectation.ok) {
      refuse('pilot_evidence_failed', 'The pilot reports ' + name + ' as failed');
    }
    if (expectation.kind === 'status' && entry.value !== expectation.value) {
      refuse('pilot_evidence_failed', 'The pilot reports ' + name + ' = ' + entry.value);
    }
  }
  for (const name of [PILOT_EVIDENCE.ownerActiveMs, PILOT_EVIDENCE.providerTimeMs]) {
    const entry = evidenceValue(normalized.evidence, 'count', name);
    if (!entry) {
      refuse('pilot_evidence_missing', 'The accepted pilot has no ' + name + ' measurement');
    }
  }
  return true;
}

export function validatePilotAcceptance(review) {
  if (!exactKeys(review, ACCEPTANCE_KEYS)) {
    refuse('invalid_pilot_acceptance', 'A pilot acceptance has unexpected or missing fields');
  }
  if (review.v !== RELEASE_VERSION || review.kind !== PILOT_ACCEPTANCE_KIND) {
    refuse('invalid_pilot_acceptance', 'Unsupported acceptance version or kind');
  }
  if (typeof review.pilotDigest !== 'string' || !DIGEST_PATTERN.test(review.pilotDigest)) {
    refuse('invalid_pilot_acceptance', 'An acceptance is bound to the exact pilot digest');
  }
  if (!oneOf(review.service, SERVICE_IDS)) {
    refuse('invalid_pilot_acceptance', 'An acceptance names a service the catalogue knows');
  }
  if (!oneOf(review.decision, PILOT_DECISIONS)) {
    refuse('invalid_pilot_acceptance', 'An acceptance names an unknown decision');
  }
  if (!exactKeys(review.reviewer, REVIEWER_KEYS)) {
    refuse('invalid_pilot_acceptance', 'An acceptance names one reviewer role and independence');
  }
  if (!oneOf(review.reviewer.role, REVIEWER_ROLES)) {
    refuse('review_role_not_allowed',
      'Only the orchestration owner reviews a pilot acceptance');
  }
  if (review.reviewer.independent !== true) {
    refuse('reviewer_not_independent', 'The pilot reviewer must attest independence from the participant');
  }
  isoOrRefuse(review.decidedAt, 'decidedAt');
  textOrRefuse(review.rationale, 'rationale', { min: 10, max: 300 });
  const normalized = {
    v: RELEASE_VERSION,
    kind: PILOT_ACCEPTANCE_KIND,
    pilotDigest: review.pilotDigest,
    service: review.service,
    decision: review.decision,
    reviewer: Object.freeze({ role: review.reviewer.role, independent: true }),
    decidedAt: review.decidedAt,
    rationale: review.rationale
  };
  assertRedacted(normalized, '$pilotAcceptance');
  return deepFreeze(normalized);
}

/**
 * Review an exact pilot record. The returned acceptance is bound to the pilot
 * digest, so editing the pilot after review invalidates it.
 */
export function reviewPilot({ pilot, decision, reviewer, decidedAt, rationale } = {}) {
  const normalized = recordPilot(pilot);
  if (!oneOf(decision, PILOT_DECISIONS)) {
    refuse('invalid_pilot_acceptance', 'The review decision must be approved or rejected');
  }
  if (Date.parse(decidedAt) < Date.parse(normalized.completedAt)) {
    refuse('review_before_completion', 'A pilot is reviewed after it completes');
  }
  const review = validatePilotAcceptance({
    v: RELEASE_VERSION,
    kind: PILOT_ACCEPTANCE_KIND,
    pilotDigest: pilotDigest(normalized),
    service: normalized.service,
    decision,
    reviewer,
    decidedAt,
    rationale
  });
  return review;
}

/**
 * The one gate that upgrades a pilot into independent acceptance. It refuses a
 * rehearsal, an owner run, an unverified run, a rejected or mismatched review,
 * and a completed record that is missing one of the required observations.
 */
export function assertPilotAccepted(pilot, review) {
  const normalized = recordPilot(pilot);
  const acceptance = validatePilotAcceptance(review);
  if (normalized.provenance !== 'live') {
    refuse('pilot_is_rehearsal', 'A rehearsal cannot evidence independent acceptance');
  }
  if (normalized.source !== 'independent_customer') {
    refuse('pilot_not_independent',
      'Only an independent customer pilot can evidence independent acceptance');
  }
  if (normalized.outcome !== 'completed' || normalized.verifiedLive !== true) {
    refuse('pilot_not_completed_live', 'An acceptance needs a completed, verified live pilot');
  }
  if (acceptance.service !== normalized.service ||
      acceptance.pilotDigest !== pilotDigest(normalized)) {
    refuse('acceptance_binding_mismatch', 'The acceptance belongs to another pilot record');
  }
  if (acceptance.decision !== 'approved') {
    refuse('pilot_rejected', 'The orchestration review rejected this pilot');
  }
  assertPilotEvidence(normalized);
  return true;
}

function evidenceCount(record, name) {
  const entry = record.evidence.find(item => item.kind === 'count' && item.name === name);
  return entry ? entry.value : null;
}

/**
 * Summarize the pilot ledger for one service. Rehearsals are reported as
 * `rehearsed` and never promoted to a completed live status.
 */
export function pilotSummary(records, service, reviews = []) {
  if (!oneOf(service, SERVICE_IDS)) {
    refuse('invalid_pilot', 'A pilot summary names a service the catalogue knows');
  }
  if (!Array.isArray(records) || !Array.isArray(reviews)) {
    refuse('invalid_pilot', 'A pilot summary needs record and review arrays');
  }
  const normalized = records.map(recordPilot);
  const acceptances = reviews.map(validatePilotAcceptance);
  const forService = normalized.filter(record => record.service === service);

  const liveDisposable = forService.filter(record =>
    record.source === 'owner_disposable' && record.provenance === 'live' &&
    record.outcome === 'completed' && record.verifiedLive);
  const liveIndependent = forService.filter(record =>
    record.source === 'independent_customer' && record.provenance === 'live' &&
    record.outcome === 'completed' && record.verifiedLive);
  const accepted = liveIndependent.filter(record => {
    const digest = pilotDigest(record);
    return acceptances.some(review =>
      review.service === service && review.pilotDigest === digest &&
      review.decision === 'approved');
  });

  const rehearsalSeen = forService.some(record => record.provenance === 'rehearsal');
  const abandoned = forService.some(record =>
    record.provenance === 'live' && record.outcome === 'abandoned');

  const disposableStatus = liveDisposable.length > 0
    ? 'live_completed'
    : (rehearsalSeen ? 'rehearsed' : (abandoned ? 'live_abandoned' : 'none'));
  const independentStatus = accepted.length > 0
    ? 'accepted'
    : (liveIndependent.length > 0
      ? 'completed_pending_review'
      : (rehearsalSeen ? 'rehearsed' : (abandoned ? 'live_abandoned' : 'none')));

  const measured = accepted[0] ?? liveIndependent[0] ?? null;
  return deepFreeze({
    service,
    disposable: {
      status: disposableStatus,
      count: liveDisposable.length,
      countsTowardRelease: liveDisposable.length > 0
    },
    independent: {
      status: independentStatus,
      count: liveIndependent.length,
      accepted: accepted.length > 0,
      digest: accepted[0] ? pilotDigest(accepted[0]) : null
    },
    measured: measured
      ? {
          ownerActiveMs: evidenceCount(measured, PILOT_EVIDENCE.ownerActiveMs),
          providerTimeMs: evidenceCount(measured, PILOT_EVIDENCE.providerTimeMs)
        }
      : null
  });
}

/**
 * A validated, immutable pilot ledger. Duplicate records are refused so one
 * run cannot be counted twice.
 */
export function createPilotRegistry(records = []) {
  if (!Array.isArray(records)) {
    refuse('invalid_pilot_registry', 'A pilot registry needs an array of records');
  }
  const validated = records.map(recordPilot);
  const digests = new Set();
  const slots = new Set();
  for (const record of validated) {
    const digest = pilotDigest(record);
    if (digests.has(digest)) {
      refuse('duplicate_pilot', 'The same pilot record is listed twice');
    }
    digests.add(digest);
    const slot = record.service + ':' + record.source + ':' + record.startedAt;
    if (slots.has(slot)) {
      refuse('duplicate_pilot', 'Two pilots claim the same service, source and start');
    }
    slots.add(slot);
  }
  const frozen = validated.map(record => deepFreeze(record));
  return Object.freeze({
    v: RELEASE_VERSION,
    kind: PILOT_REGISTRY_KIND,
    records: Object.freeze(frozen),
    forService(service) {
      return Object.freeze(frozen.filter(record => record.service === service));
    },
    summary(service, reviews = []) {
      return pilotSummary(frozen, service, reviews);
    },
    counts: Object.freeze({
      total: frozen.length,
      live: frozen.filter(record => record.provenance === 'live').length,
      rehearsal: frozen.filter(record => record.provenance === 'rehearsal').length
    })
  });
}

export function isPilotRecord(value) {
  return isPlainObject(value) && value.kind === PILOT_KIND;
}
