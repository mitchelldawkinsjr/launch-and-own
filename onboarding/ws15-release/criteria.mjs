// WS15 — release and documentation criteria.
//
// The closed vocabulary the pilot ledger, the service guides, the rollout and
// rollback plans, the release-matrix proposals and the final report agree on.
// Nothing in this file performs I/O, calls a provider or reads a credential:
// it is the shared language, not a release action.

export const RELEASE_VERSION = 1;

export const RELEASE_RECORD_KIND = 'launch-and-own-release-readiness-record';
export const RELEASE_REPORT_KIND = 'launch-and-own-release-report';
export const PILOT_KIND = 'launch-and-own-pilot-record';
export const PILOT_REGISTRY_KIND = 'launch-and-own-pilot-registry';
export const PILOT_ACCEPTANCE_KIND = 'launch-and-own-pilot-acceptance';
export const GUIDE_KIND = 'launch-and-own-service-guide';
export const ROLLOUT_PLAN_KIND = 'launch-and-own-rollout-plan';
export const ROLLBACK_PLAN_KIND = 'launch-and-own-rollback-plan';
export const MATRIX_PROPOSAL_KIND = 'launch-and-own-release-matrix-proposal';
export const MATRIX_REVIEW_KIND = 'launch-and-own-orchestration-review';

export const FRICTION_REPORT_KIND = 'launch-and-own-friction-parity-report';
export const SECURITY_REVIEW_KIND = 'launch-and-own-security-resilience-review';

// The services WS13 measures through the activation shell. Only these are
// included in the M4 release verdict. `zip_launch` is the measured baseline and
// `assistant` runs in its own setup wizard; both are listed for context and are
// still governed by the release matrix.
export const RELEASE_SCOPE_SERVICES = Object.freeze([
  'forms',
  'domain',
  'redirects',
  'email_routing',
  'analytics',
  'previews'
]);
export const CONTEXT_SERVICES = Object.freeze(['zip_launch', 'assistant']);

// The release-matrix surface each catalogue service is actually released on.
// A proposal for an unrelated surface never counts as that service's release,
// and a context service keeps its own long-standing matrix surface.
export const SERVICE_RELEASE_SURFACE = Object.freeze({
  zip_launch: 'browser_zip',
  assistant: 'customer_owned_assistant',
  forms: 'service_activation',
  domain: 'service_activation',
  redirects: 'service_activation',
  email_routing: 'service_activation',
  analytics: 'service_activation',
  previews: 'service_activation'
});

// Matrix access values that actually grant a customer access. `not_available`
// and `instructions_only` are not releases of an activation service.
export const GRANTING_MATRIX_ACCESS = Object.freeze([
  'hosted_beta',
  'external_beta',
  'public'
]);

// A pilot is either the owner's disposable run (throwaway resources the owner
// consents to delete) or an independent customer's own run. The second one is
// the only one that can evidence independent acceptance.
export const PILOT_SOURCES = Object.freeze(['owner_disposable', 'independent_customer']);
export const PILOT_PROVENANCE = Object.freeze(['rehearsal', 'live']);
export const PILOT_OUTCOMES = Object.freeze(['completed', 'abandoned']);
export const PILOT_PARTICIPANTS = Object.freeze(['owner', 'independent_customer']);

export const CONSENT_SCOPES = Object.freeze([
  'pilot_activation',
  'exact_artifact',
  'provider_costs',
  'data_export'
]);

export const PILOT_EVIDENCE_KINDS = Object.freeze(['check', 'count', 'status', 'refusal', 'note']);

// The observations an independent pilot must carry before it can be accepted.
// Names are stable and closed; the values are checked, not just the shape.
export const PILOT_EVIDENCE = Object.freeze({
  verification: 'verification_state',
  publication: 'publication_verified',
  secrets: 'secret_prompts',
  identifiers: 'copied_identifiers',
  duplicateFacts: 'duplicate_facts',
  costs: 'provider_costs_acknowledged',
  ownerActiveMs: 'owner_active_ms',
  providerTimeMs: 'provider_time_ms'
});

export const PILOT_EVIDENCE_EXPECTATIONS = Object.freeze({
  'verification_state': { kind: 'status', value: 'live_verified' },
  'publication_verified': { kind: 'check', ok: true },
  'secret_prompts': { kind: 'count', value: 0 },
  'copied_identifiers': { kind: 'count', value: 0 },
  'duplicate_facts': { kind: 'count', value: 0 },
  'provider_costs_acknowledged': { kind: 'check', ok: true }
});

// The five-minute target is measured, never promised. A pilot records the
// measured number; the release record compares it with this threshold.
export const FIVE_MINUTE_TARGET_MS = 300000;

export const RELEASE_STATES = Object.freeze([
  'blocked',
  'prerequisites_ready',
  'disposable_pilot_complete',
  'independent_verified',
  'released'
]);

export const RELEASE_VERDICTS = Object.freeze(['blocked', 'partial', 'released']);

// The release ladder. `verification` mirrors the distribution release gate:
// hosted beta needs observed owner-live evidence, external beta and public need
// independent-live evidence, and public also needs explicit owner release
// approval.
export const ROLLOUT_LADDER = Object.freeze([
  Object.freeze({
    stage: 'not_available',
    access: 'not_available',
    verification: 'ci_only',
    requires: Object.freeze([])
  }),
  Object.freeze({
    stage: 'hosted_beta',
    access: 'hosted_beta',
    verification: 'owner_live',
    requires: Object.freeze([
      'security_review', 'friction_verified', 'guide', 'disposable_pilot', 'rollout_and_rollback'
    ])
  }),
  Object.freeze({
    stage: 'external_beta',
    access: 'external_beta',
    verification: 'independent_live',
    requires: Object.freeze([
      'independent_pilot', 'measured_owner_time', 'rollback_rehearsed'
    ])
  }),
  Object.freeze({
    stage: 'public',
    access: 'public',
    verification: 'independent_live',
    requires: Object.freeze(['owner_release_approval'])
  })
]);

export const ROLLOUT_STAGES = Object.freeze(ROLLOUT_LADDER.map(entry => entry.stage));
export const MATRIX_ACCESS = Object.freeze(['not_available', 'instructions_only', 'hosted_beta', 'external_beta', 'public']);
export const MATRIX_IMPLEMENTATION = Object.freeze(['planned', 'in_pr', 'merged', 'deployed']);
export const MATRIX_VERIFICATION = Object.freeze(['not_tested', 'ci_only', 'owner_live', 'independent_live']);

export const PILOT_DECISIONS = Object.freeze(['approved', 'rejected']);
export const MATRIX_DECISIONS = Object.freeze(['approved', 'rejected']);
export const REVIEWER_ROLES = Object.freeze(['orchestration']);

// Per-service release criteria. `scope` says whether the criterion can block a
// service outright (`required`), only independent acceptance (`acceptance`) or
// only the availability change (`release_action`).
export const RELEASE_CRITERIA = Object.freeze([
  Object.freeze({
    id: 'security_review',
    label: 'Independent security and resilience review passed',
    scope: 'required',
    requirement:
      'WS14 reports a passed review covering every adversarial category before a service is released.'
  }),
  Object.freeze({
    id: 'friction_verified',
    label: 'Owner friction measured against the connected ZIP launch',
    scope: 'required',
    requirement:
      'WS13 measures the service activation and reports no failed criterion. A pending five-minute ' +
      'measurement is reported honestly and blocks independent acceptance, not the prerequisites.'
  }),
  Object.freeze({
    id: 'guide',
    label: 'Support and uninstall guide published from the catalogue',
    scope: 'required',
    requirement:
      'The service guide names what the owner needs, the published provider costs and limits, how to ' +
      'get help without sharing credentials, and exactly what uninstall removes or retains.'
  }),
  Object.freeze({
    id: 'disposable_pilot',
    label: 'Consented disposable pilot completed',
    scope: 'required',
    requirement:
      'A live, consented owner run on throwaway resources reached a verified live state. A rehearsal never counts.'
  }),
  Object.freeze({
    id: 'independent_pilot',
    label: 'Consented independent customer pilot accepted',
    scope: 'acceptance',
    requirement:
      'A live, consented independent customer completed the activation with redacted evidence and an ' +
      'orchestration review accepted that exact record. Owner-reported runs never satisfy this.'
  }),
  Object.freeze({
    id: 'measured_owner_time',
    label: 'Owner-active time measured under five minutes',
    scope: 'acceptance',
    requirement:
      'The accepted independent pilot records measured owner-active time at or under the five-minute ' +
      'target. A rehearsal reports not measured and is refused.'
  }),
  Object.freeze({
    id: 'rollout_and_rollback',
    label: 'Staged rollout and rollback plan ready',
    scope: 'required',
    requirement:
      'A validated ladder plan and a rollback plan that reverts availability and lists the export or ' +
      'acknowledgement gate exist before the first promotion.'
  }),
  Object.freeze({
    id: 'matrix_review',
    label: 'Release-matrix update approved by orchestration review',
    scope: 'release_action',
    requirement:
      'The exact matrix proposal is bound to an orchestration review before it can be applied. WS15 ' +
      'never writes the shared release matrix itself.'
  })
]);

export const RELEASE_CRITERIA_IDS = Object.freeze(RELEASE_CRITERIA.map(entry => entry.id));

export const DISCLOSURE = Object.freeze({
  ownership:
    'Every service runs in accounts the owner controls. Launch & Own holds no durable credential for ' +
    'them and never expands its provider scopes for a pilot.',
  costs:
    'Provider costs and limits shown in the guides are published allowances, not the owner\'s current ' +
    'usage. Any paid plan or external registrar charge stays with the owner.',
  pilots:
    'A disposable pilot is owner evidence only. It never becomes independent customer acceptance and ' +
    'never by itself changes availability.',
  availability:
    'A release record is not general availability. The release matrix governs every service, and a ' +
    'matrix update needs the orchestration review recorded here.',
  redaction:
    'Pilot and review records carry stable labels, counts, codes and digests only. A credential, ' +
    'contact address, phone number, bare domain, provider URL or copied identifier is refused at ' +
    'record time.',
  independence:
    'WS15 consumes the measured WS13 friction report and the WS14 security review. It does not ' +
    're-measure or re-certify them, and a green offline suite is not live provider evidence.'
});

export const STATUS_THRESHOLD_CODES = Object.freeze({
  not_measured: 'friction_not_measured',
  rehearsal_only: 'pilot_rehearsal_only',
  independent_missing: 'independent_pilot_missing',
  guide_missing: 'guide_missing',
  security_missing: 'security_review_missing',
  plan_missing: 'rollout_plan_missing',
  matrix_missing: 'matrix_update_not_proposed'
});
