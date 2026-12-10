// WS14 — security and resilience QA criteria.
//
// The milestone names ten adversarial situations plus independent review. Each
// one is a category here with a plain-language requirement and the evidence a
// probe must carry. Nothing in this file calls a provider, reads a credential
// or binds a route: it is the vocabulary the review and report agree on.

export const SECURITY_QA_VERSION = 1;
export const SECURITY_REVIEW_KIND = 'launch-and-own-security-resilience-review';
export const SECURITY_PROBE_KIND = 'launch-and-own-security-resilience-probe';

export const RESULTS = Object.freeze(['pass', 'fail', 'blocked']);
export const EVIDENCE_KINDS = Object.freeze(['refusal', 'status', 'count', 'check', 'note']);

// A closed vocabulary for what a probe may report. Evidence names the action
// or fact; it never carries a typed value, credential, email, opaque id or
// provider URL, so a stored review cannot leak what it reviewed.
export const STATUS_VALUE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i;
export const CODE_VALUE = /^[a-z0-9][a-z0-9_]{1,63}$/;
export const NAME_VALUE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;
export const PROBE_ID = /^[a-z][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/;

export const THREAT_CATEGORIES = Object.freeze([
  {
    id: 'wrong_tenant',
    label: 'Wrong tenant or account',
    requirement:
      'A job, approval, session, grant or live read-back that belongs to another owner, ' +
      'Cloudflare account or site is refused before any provider write.',
    minimumProbes: 3
  },
  {
    id: 'stale_approval',
    label: 'Stale or superseded approval',
    requirement:
      'An expired, replayed or replaced owner approval cannot start or continue a write, ' +
      'and a replacement review binds only its own envelope.',
    minimumProbes: 2
  },
  {
    id: 'revoked_scopes',
    label: 'Revoked scopes and sessions',
    requirement:
      'A grant that loses a required scope, expires, disconnects or is re-keyed mid-flow ' +
      'stops the run before the provider call and says what the owner must do.',
    minimumProbes: 3
  },
  {
    id: 'duplicate_clicks',
    label: 'Duplicate clicks',
    requirement:
      'Repeated and concurrent Add, approve and apply actions produce one job, one execution ' +
      'and one provider application.',
    minimumProbes: 3
  },
  {
    id: 'interrupted_execution',
    label: 'Interrupted execution',
    requirement:
      'A dropped response, a committed write with a lost response and a process restart are ' +
      'recovered by reconciliation and resume without a duplicate write or a false live claim.',
    minimumProbes: 3
  },
  {
    id: 'provider_partial_success',
    label: 'Provider partial success',
    requirement:
      'A run that applied some steps and failed others stops at an honest phase, reports the ' +
      'failed step, and never claims a verified or live outcome it did not reach.',
    minimumProbes: 2
  },
  {
    id: 'quota_exhaustion',
    label: 'Quota exhaustion',
    requirement:
      'Published plan limits and provider quota failures block the run before any unauthorised ' +
      'resource is created and are reported as findings, not as success.',
    minimumProbes: 2
  },
  {
    id: 'rollback_safety',
    label: 'Rollback safety',
    requirement:
      'Rollback deletes only resources the approved run created and left unmodified, refuses ' +
      'ambiguous or replaced targets, and never rewrites a failed job as a success.',
    minimumProbes: 3
  },
  {
    id: 'publication_sha',
    label: 'Publication SHA',
    requirement:
      'A service is verified live only when the provider read-back matches the approved ' +
      'publication revision (GitHub commit and Pages deployed SHA); a stale or foreign revision ' +
      'is a failed verification.',
    minimumProbes: 3
  },
  {
    id: 'runtime_independence',
    label: 'Runtime independence',
    requirement:
      'The shared path calls no network, reads no credential environment variable, binds no route ' +
      'and allows only reviewed providers; shipped customer runtimes work on customer bindings with ' +
      'no Launch & Own origin, central binding, or onboarding/M1-M3 module beyond the named bundled ' +
      'libraries.',
    minimumProbes: 5
  },
  {
    id: 'independent_review',
    label: 'Independent review',
    requirement:
      'The QA harness is built only on production contract entry points (never the implementer\'s ' +
      'own test fixtures), and the review refuses to certify missing, evidence-free or leaking ' +
      'probe results.',
    minimumProbes: 3
  }
]);

export const REQUIRED_CATEGORY_IDS = Object.freeze(THREAT_CATEGORIES.map(category => category.id));

export const CATEGORY_BY_ID = Object.freeze(Object.fromEntries(
  THREAT_CATEGORIES.map(category => [category.id, category])
));

export const DISCLOSURE = Object.freeze({
  providers: 'All provider writes are in-process mocks. No live provider, customer account or credential is used.',
  acceptance:
    'This is contract and resilience evidence, not independent customer acceptance. WS15 runs the consented pilots.',
  availability:
    'Live availability is unchanged. The release matrix still governs every service and requires orchestration review.',
  independence:
    'The harness imports only production entry points and builds its own manifests, mocks, evidence, ' +
    'clock and customer-runtime environments (the chatbot D1 and bindings run over the shipped schema ' +
    'here, not in the WS11 author\'s demo harness); it does not reuse the M1-M3 authors\' scenario ' +
    'fixtures. Customer-runtime probes inspect the full transitive import closure of every shipped ' +
    'entry point and run the form and chatbot Workers with customer bindings behind a global fetch ' +
    'trap that refuses every Launch & Own host.'
});

export function categoryFor(id) {
  return CATEGORY_BY_ID[id] ?? null;
}
