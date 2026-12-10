// WS15 — shared test inputs.
//
// The measured inputs are real: WS13's ZIP trace and activation-shell journeys,
// and WS14's adversarial probes. The pilot, rollout and matrix builders are
// fixtures for the release gates; they are labelled synthetic where used so a
// test can never be mistaken for a live customer pilot.

import { loadDistributionMatrix } from '../../distribution/release-gates.mjs';
import { buildFrictionReport } from '../../onboarding/ws13-friction/index.mjs';
import { buildSecurityReview } from '../../onboarding/ws14-security/index.mjs';
import * as release from '../../onboarding/ws15-release/index.mjs';
import { measureSupportedServices, measureZipLaunchBaseline } from '../ws13-friction/support.mjs';
import { runProbes } from '../ws14-security/runner.mjs';

export { release };

export const NOW = '2026-12-09T12:00:00.000Z';
export const PILOT_START = '2026-12-01T10:00:00.000Z';
export const PILOT_END = '2026-12-01T10:04:00.000Z';
export const REVIEWED_AT = '2026-12-02T12:00:00.000Z';
export const PUBLIC_EVIDENCE = Object.freeze([
  'https://github.com/mitchelldawkinsjr/launch-and-own/issues/302'
]);

let cached = null;

/** The real WS13 and WS14 inputs plus the generated guides and current matrix. */
export function realInputs() {
  cached ??= (async () => {
    const zip = await measureZipLaunchBaseline();
    const services = await measureSupportedServices();
    const friction = buildFrictionReport({ zip, services, generatedAt: NOW });
    const { results, independence } = await runProbes();
    const security = buildSecurityReview({
      probes: results,
      independence,
      generatedAt: NOW
    });
    const matrix = loadDistributionMatrix();
    const guides = release.buildAllGuides();
    return { friction, security, matrix, guides };
  })();
  return cached;
}

export function evidence() {
  return [
    { kind: 'status', name: 'verification_state', value: 'live_verified' },
    { kind: 'check', name: 'publication_verified', ok: true },
    { kind: 'count', name: 'secret_prompts', value: 0 },
    { kind: 'count', name: 'copied_identifiers', value: 0 },
    { kind: 'count', name: 'duplicate_facts', value: 0 },
    { kind: 'check', name: 'provider_costs_acknowledged', ok: true },
    { kind: 'count', name: 'owner_active_ms', value: 240000 },
    { kind: 'count', name: 'provider_time_ms', value: 60000 }
  ];
}

function basePilot(overrides = {}) {
  const consent = {
    scopes: [...release.CONSENT_SCOPES],
    grantedAt: '2026-12-01T09:00:00.000Z',
    exactArtifact: true,
    providerCostsAcknowledged: true,
    disposableData: true,
    ...(overrides.consent ?? {})
  };
  const attestation = {
    participant: 'owner',
    consentRecorded: true,
    independentOfOwner: false,
    ...(overrides.attestation ?? {})
  };
  return {
    v: 1,
    kind: release.PILOT_KIND,
    service: 'domain',
    source: 'owner_disposable',
    provenance: 'live',
    consent,
    attestation,
    outcome: 'completed',
    verifiedLive: true,
    startedAt: PILOT_START,
    completedAt: PILOT_END,
    evidence: overrides.evidence ?? evidence(),
    ...overrides,
    consent,
    attestation
  };
}

export function disposablePilot(overrides = {}) {
  return release.recordPilot(basePilot(overrides));
}

export function independentPilot(overrides = {}) {
  return release.recordPilot(basePilot({
    source: 'independent_customer',
    attestation: {
      participant: 'independent_customer',
      consentRecorded: true,
      independentOfOwner: true
    },
    consent: { disposableData: false },
    ...overrides
  }));
}

export function rehearsalPilot(overrides = {}) {
  return release.recordPilot(basePilot({ provenance: 'rehearsal', ...overrides }));
}

export function acceptance(pilot, overrides = {}) {
  return release.reviewPilot({
    pilot,
    decision: 'approved',
    reviewer: { role: 'orchestration', independent: true },
    decidedAt: REVIEWED_AT,
    rationale: 'Independent customer completed the exact activation with redacted evidence.',
    ...overrides
  });
}

export function proposal(matrix, overrides = {}) {
  return release.proposeMatrixUpdate({
    matrix,
    surface: 'service_activation',
    service: 'domain',
    label: 'Service activation (M4)',
    target: { implementation: 'deployed', access: 'hosted_beta', verification: 'owner_live' },
    evidenceRefs: ['pilot:domain/independent/2026-12-01'],
    rationale: 'An accepted independent customer pilot evidences this exact activation.',
    ...overrides
  });
}

export function matrixReview(matrixProposal, overrides = {}) {
  return release.reviewMatrixProposal({
    proposal: matrixProposal,
    reviewer: { role: 'orchestration', independent: true },
    decision: 'approved',
    decidedAt: REVIEWED_AT,
    rationale: 'Reviewed the exact proposal, its pilot evidence and the public link.',
    publicEvidence: PUBLIC_EVIDENCE,
    ...overrides
  });
}

/**
 * A clearly synthetic friction report used only to exercise the acceptance
 * path. Real friction is measured by WS13 and currently fails every service.
 */
export function syntheticFriction({ passing = ['domain'] } = {}) {
  return {
    v: 1,
    kind: release.FRICTION_REPORT_KIND,
    generatedAt: NOW,
    verdicts: {
      pass: passing.length,
      pending: 0,
      fail: 0,
      blocked: 0,
      overall: 'pass'
    },
    baseline: {
      service: 'zip_launch',
      label: 'ZIP upload to hosted launch',
      generatedAt: NOW,
      counts: {
        requiredClicks: 2,
        optionalClicks: 2,
        conditionalClicks: 2,
        providerApprovals: 0,
        manualInputs: 2,
        effort: 4,
        dashboards: ['onboard']
      }
    },
    services: passing.map(service => ({
      service,
      label: service,
      parity: { verdict: 'pass', checks: [] }
    }))
  };
}

export function buildInputs(overrides = {}) {
  return {
    generatedAt: NOW,
    friction: null,
    security: null,
    pilots: [],
    pilotReviews: [],
    guides: [],
    matrix: null,
    availabilityByService: {},
    proposals: [],
    matrixReviews: [],
    ...overrides
  };
}
