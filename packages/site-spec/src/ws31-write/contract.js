// WS31 owner review handoff contract (M6 hub #313, work thread #420).
//
// Pure data/constants. No Node built-ins, filesystem writes, network calls,
// provider bindings, publication actions, deployment or release-matrix edits
// live in this file. WS31 packages the live WS29 integration QA evidence and
// WS30 independent adversarial review evidence into an owner-reviewable
// handoff: registry/CLI/docs, preview and generated source examples,
// compatibility and performance reports, external integrations requiring
// consent, feature-flag/rollback procedure, production readiness blockers and
// the exact commit. It proposes a separate owner-controlled disposable pilot
// and independent customer acceptance only after owner signoff.

import {
  WS29_GROUP_IDS,
  WS29_M5_FIXTURES
} from '../ws29-integration/contract.js';

export const WS31_SCHEMA = 'launch-and-own/ws31-owner-review-handoff';
export const WS31_VERSION = 1;
export const WS31_REGISTRY_SCHEMA = 'launch-and-own/ws31-owner-review-registry';
export const WS31_REGISTRY_VERSION = 1;
export const WS31_COMPATIBILITY_SCHEMA = 'launch-and-own/ws31-compatibility-report';
export const WS31_COMPATIBILITY_VERSION = 1;
export const WS31_PERFORMANCE_SCHEMA = 'launch-and-own/ws31-performance-report';
export const WS31_PERFORMANCE_VERSION = 1;
export const WS31_VALIDATION_SCHEMA = 'launch-and-own/ws31-handoff-validation';
export const WS31_VALIDATION_VERSION = 1;
export const WS31_CLI_SCHEMA = 'launch-and-own/ws31-cli';
export const WS31_CLI_VERSION = 1;
export const WS31_PILOT_SCHEMA = 'launch-and-own/ws31-owner-disposable-pilot-proposal';
export const WS31_PILOT_VERSION = 1;
export const WS31_ACCEPTANCE_SCHEMA = 'launch-and-own/ws31-independent-customer-acceptance-proposal';
export const WS31_ACCEPTANCE_VERSION = 1;
export const WS31_ROLLBACK_SCHEMA = 'launch-and-own/ws31-feature-flag-rollback-procedure';
export const WS31_ROLLBACK_VERSION = 1;

export const WS31_NOTICE =
  'WS31 is an offline owner review handoff built from live WS29 integration QA and WS30 independent adversarial review evidence for the existing offline-only M0-M5 site-spec slices. It records registry, CLI, docs, preview and generated source examples, compatibility and performance reports, external integrations requiring consent, feature-flag/rollback procedure, production readiness blockers and the exact commit. It does not record owner acceptance, start a pilot, deploy, publish, call a provider, spend money, broaden OAuth scopes or change distribution/release-matrix.json.';

export const WS31_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';

export const WS31_SCOPE = Object.freeze({
  milestone: 'M6 — Independent integration QA and release acceptance (no deployment)',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workThread: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/420',
  workstream: 'WS31 — write owner review handoff: registry/CLI/docs, examples, compatibility and performance reports, consent, rollback, blockers and exact commit',
  approvedScope: WS31_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-owner-review-handoff-slice',
  productionWired: false,
  productionSideEffects: false,
  deploymentImplemented: false,
  publicationImplemented: false,
  providerCalls: false,
  releaseMatrixChanged: false,
  ownerAcceptanceRecorded: false,
  pilotStarted: false
});

export const WS31_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws31-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws17-registry@1',
    'ws18-industry@1',
    'ws19-multi@1',
    'ws20-local@1',
    'ws22-independent@1',
    'ws23-verify@1',
    'ws24-security@1',
    'ws25-approved@1',
    'ws26-deterministic@1',
    'ws27-standalone@1',
    'ws28-contact@1',
    'ws29-integration@1',
    'ws30-independent@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none; WS31 reads the existing offline preview/source-export entry points without adding a build step',
  pureCoreNodeBuiltins: false,
  nodeOnlyAdapters: Object.freeze(['./runner.js', './exporter.js', './verify.js', './cli.js']),
  networkRequired: false,
  centralServicesRequired: false,
  providerCalls: 'none',
  publicationActions: false,
  deploymentActions: false,
  routesChanged: false,
  hostedChanges: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false
});

export const WS31_LIMITS = Object.freeze({
  maxPreviewFiles: 256,
  maxHandoffBytes: 1024 * 1024,
  maxHandoffMarkdownBytes: 256 * 1024,
  maxMeasurementMs: 600000,
  maxSourceArchiveBytes: 2 * 1024 * 1024,
  maxStaticArchiveBytes: 2 * 1024 * 1024,
  maxMessageChars: 500
});

export const WS31_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  outputRequired: 'output_required',
  outputExists: 'output_exists',
  outputParentMissing: 'output_parent_missing',
  outputWriteFailed: 'output_write_failed',
  invalidHandoff: 'invalid_handoff',
  staleCommit: 'stale_commit',
  staleMatrixDigest: 'stale_matrix_digest',
  staleHandoffDigest: 'stale_handoff_digest',
  bundleInvalid: 'bundle_invalid',
  bundleFileMissing: 'bundle_file_missing',
  bundleFileMismatch: 'bundle_file_mismatch',
  bundleEffectsRefused: 'bundle_effects_refused',
  gitCommitUnavailable: 'git_commit_unavailable',
  dirtyWorktree: 'dirty_worktree',
  unexpectedError: 'unexpected_error'
});

// Deliverables this handoff must provide; each maps to a concrete handoff
// section and verification path.
export const WS31_DELIVERABLES = Object.freeze([
  Object.freeze({
    id: 'registry',
    title: 'Owner review registry',
    section: 'registry',
    description: 'Machine-readable registry of the reconciled 35-variant/18-family catalog, M0-M6 stream posture, CLI entry points and docs.'
  }),
  Object.freeze({
    id: 'cli',
    title: 'Offline handoff CLI',
    section: 'registry.cli',
    description: 'Run/verify CLI under packages/site-spec/src/ws31-write/cli.js with no network, provider, publication or deployment action.'
  }),
  Object.freeze({
    id: 'docs',
    title: 'Owner handoff docs',
    section: 'docs',
    description: 'Slice README plus deterministic generated handoff Markdown rendered from the digest-bound handoff JSON.'
  }),
  Object.freeze({
    id: 'preview-example',
    title: 'Exact preview example',
    section: 'previewExample',
    description: 'Live WS25 manual brief -> WS26 deterministic exact preview example with route, manifest and file SHA-256 evidence.'
  }),
  Object.freeze({
    id: 'generated-source-example',
    title: 'Generated customer-owned source example',
    section: 'sourceExample',
    description: 'Live WS27 standalone source and static archive example with pinned lockfile, build script, licenses, README and entry hashes.'
  }),
  Object.freeze({
    id: 'compatibility-report',
    title: 'Compatibility report',
    section: 'compatibility',
    description: 'Backwards compatibility of legacy renderer, WS29 recomposition/determinism checks, registries, default-disabled adapter/contact and ZIP staging/publication shapes.'
  }),
  Object.freeze({
    id: 'performance-report',
    title: 'Performance report',
    section: 'performance',
    description: 'Local offline runtime/size observations plus validated recorded M4 loopback mobile Lighthouse evidence, with no production performance claim.'
  }),
  Object.freeze({
    id: 'external-integrations-consent',
    title: 'External integrations requiring consent',
    section: 'externalIntegrations',
    description: 'Explicit list of contact forms, owner-approved export, GitHub/Cloudflare publication, optional AI, existing toolkit services, chatbot and OAuth integrations with consent requirements and non-invocation evidence.'
  }),
  Object.freeze({
    id: 'feature-flag-rollback',
    title: 'Feature-flag and rollback procedure',
    section: 'rollback',
    description: 'Default-safe flags, exact rollback steps, verification commands and confirmation that no release-matrix or production state is changed.'
  }),
  Object.freeze({
    id: 'production-readiness-blockers',
    title: 'Production readiness blockers',
    section: 'productionReadiness',
    description: 'Honest blocking gaps that remain before any production launch, with owner actions and productionReady:false.'
  }),
  Object.freeze({
    id: 'exact-commit',
    title: 'Exact commit pin',
    section: 'exactCommit',
    description: 'Exact 40-character Git HEAD SHA and commit metadata bound into the handoff digest; stale commits are refused on verification.'
  }),
  Object.freeze({
    id: 'owner-disposable-pilot-proposal',
    title: 'Owner-controlled disposable pilot proposal',
    section: 'pilotProposal',
    description: 'Separate owner signoff-gated proposal that does not start automatically and creates no deployment, spend or OAuth scope change.'
  }),
  Object.freeze({
    id: 'independent-customer-acceptance-proposal',
    title: 'Independent customer acceptance proposal',
    section: 'independentAcceptanceProposal',
    description: 'Separate independent-customer acceptance proposal after owner signoff and pilot, requiring a separate release issue; owner pilot never counts as independent acceptance.'
  }),
  Object.freeze({
    id: 'release-matrix-unchanged',
    title: 'Release matrix unchanged',
    section: 'releaseMatrix',
    description: 'Read-only SHA-256 pin of distribution/release-matrix.json with changed:false; WS31 never edits the matrix.'
  })
]);

export const WS31_REQUIRED_COMPATIBILITY_CHECKS = Object.freeze([
  'ws29-backwards-compatibility',
  'legacy-site-renderer',
  'manual-brief-without-ai',
  'm5-pipeline-deterministic',
  'registries-unchanged-no-checkout',
  'native-adapter-default-disabled',
  'unconfigured-contact-default',
  'zip-staging-publication-shape',
  'ws23-live-contract-versions',
  'ws23-native-adapter-posture',
  'ws23-rollback-plan'
]);

export const WS31_REQUIRED_PERFORMANCE_MEASUREMENTS = Object.freeze([
  'ws29-integration',
  'ws30-independent-review',
  'registry-build',
  'preview-generation',
  'source-export'
]);

export const WS31_RECORDED_M4_PERFORMANCE = Object.freeze({
  sourcePath: 'packages/site-spec/test/ws22-independent/evidence/performance-report.json',
  performanceDigest: '526a0eb7106249abb2480c807e1a7b8a49f7765822899eda9ebe1e991c5b15fe',
  matrixDigest: 'b1bee8b5e968b2bb',
  status: 'target-met',
  targetMet: true,
  pageCount: 6,
  passCount: 6,
  exceptionCount: 0,
  unmeasuredCount: 0,
  scope: 'Recorded M4 mobile Lighthouse evidence on the six bundled loopback preview landing pages under simulated throttling; not production hosting, CDN or physical-device measurement.'
});

export const WS31_SOURCE_BRIEF_PATH = WS29_M5_FIXTURES.brief;
export const WS31_HOST_PATH = WS29_M5_FIXTURES.host;
export const WS31_CONTACT_CONFIG_PATH = WS29_M5_FIXTURES.contactConfig;
export const WS31_CONTACT_DEMO_CONFIG_PATH = WS29_M5_FIXTURES.contactDemoConfig;
export const WS31_CONTACT_FIELDS_PATH = WS29_M5_FIXTURES.contactFields;
export const WS31_RELEASE_MATRIX_PATH = 'distribution/release-matrix.json';
export const WS31_REQUIRED_WS29_GROUPS = Object.freeze([...WS29_GROUP_IDS]);

// External integrations that require explicit owner or customer consent before
// any live action. WS31 itself invokes none of them.
export const WS31_EXTERNAL_INTEGRATIONS = Object.freeze([
  Object.freeze({
    id: 'customer-contact-form',
    label: 'Customer-owned Cloudflare contact form Worker',
    contracts: Object.freeze(['WS3', 'WS7', 'WS15', 'WS28', 'hub#88', 'hub#89', 'hub#237']),
    provider: 'customer-forms',
    defaultState: 'unconfigured',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'WS28 config enabled:true, mode:live, provider:customer-forms',
      'validated WS3 contactForm attachment { workerUrl, sitekey }',
      '#89 limits within ranges (retentionDays 1-365, maxSubmissionsPerDay 1-1000, maxBodyBytes 256-65536)',
      '#89 consent { costApproved:true, privacyApproved:true } as structured data',
      'customer-owned Worker creation and WS7 live-evidence verification under separate owner approval'
    ]),
    consentKeys: Object.freeze(['costApproved', 'privacyApproved']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'Offline mock/demo only here; unconfigured and demo render no form and refuse submissions. No Worker is created and no message is sent.'
  }),
  Object.freeze({
    id: 'owner-approved-export',
    label: 'Exact owner-approved export sink',
    contracts: Object.freeze(['WS23', 'WS24', 'WS26', 'WS27']),
    provider: 'host-supplied export sink callback',
    defaultState: 'not-invoked',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'ADR-WS24-001 exact scope owner-approved decision',
      'authenticated host session and matching tenant/owner/site/revision identity',
      'exact WS24 approval digest bound to the current plan and trusted report hash',
      'exact WS26/WS27 preview/approval gate before the host sink is called'
    ]),
    consentKeys: Object.freeze(['approval.digest', 'approval.reportHash', 'decision.status']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'WS30/WS29 evidence shows 1 sink call for each valid approved export probe and 0 sink calls for every refusal. WS31 writes only brand-new local example output directories.'
  }),
  Object.freeze({
    id: 'github-cloudflare-publication',
    label: 'Existing GitHub/Cloudflare publication path',
    contracts: Object.freeze(['WS23 boundary github-cloudflare-publication', 'distribution/release-matrix.json']),
    provider: 'GitHub repository and Cloudflare account owned by the customer',
    defaultState: 'not-invoked',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'authenticated owner session with existing GitHub/Cloudflare OAuth connection',
      'explicit owner publication approval bound to exact artifact/revision digest',
      'SHA-pinned deployment verification and production HTML digest checks',
      'separate release approval before any availability or matrix change'
    ]),
    consentKeys: Object.freeze(['ownerApprovalDigest', 'publicationApproval', 'releaseApproval']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'WS31 does not implement publication, create resources, deploy or edit distribution/release-matrix.json.'
  }),
  Object.freeze({
    id: 'optional-ai-brief-copy',
    label: 'Optional AI brief/copy drafting',
    contracts: Object.freeze(['WS25', 'site/draft-site.mjs', 'issue#165']),
    provider: 'customer-configured env.AI binding and SITE_AI_MODEL via existing site/draft-site.mjs',
    defaultState: 'manual-only',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'explicit useAi:true option for a missing copy field',
      'existing env.AI.run binding and validated SITE_AI_MODEL configuration',
      'manual offline brief adapter remains available without AI',
      'model output treated as untrusted structured data and validated against the approved registry'
    ]),
    consentKeys: Object.freeze(['useAi', 'env.AI', 'env.SITE_AI_MODEL']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'WS31 uses the manual WS25 brief adapter only; aiRequested/aiUsed are false and no model or provider is called.'
  }),
  Object.freeze({
    id: 'existing-toolkit-services',
    label: 'Existing post-launch toolkit services (custom domain, email routing, visitor insights, SEO/redirects, preview access)',
    contracts: Object.freeze(['#237 M2 WS8 existing toolkit adapters', 'onboarding/ws8-existing/README.md']),
    provider: 'Existing provider permissions, DNS/MX and Cloudflare analytics/redirects',
    defaultState: 'not-invoked',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'each service keeps its own exact mutation review and approval digest',
      'custom domain and email routing require explicit DNS/MX review and consent',
      'visitor insights requires analytics consent plus separate privacy/beacon acknowledgement',
      'no mailbox-hosting, delivery or live verification claim without consented evidence'
    ]),
    consentKeys: Object.freeze(['exactReviewDigest', 'serviceAuthorization', 'analyticsConsent', 'privacyAcknowledgement']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'WS31 performs no DNS, MX, email, analytics, SEO redirect or preview-access mutation.'
  }),
  Object.freeze({
    id: 'customer-ai-chatbot',
    label: 'Customer-owned AI chatbot service',
    contracts: Object.freeze(['#237 M3 WS11 customer AI chatbot', 'assistant/chatbot/README.md']),
    provider: 'customer-owned Cloudflare Worker/D1/Turnstile deployment',
    defaultState: 'uninstalled',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'owner records an explicit chatbot scope decision (no default scope)',
      'reviewed M0 provisioning/security WIRING_PATCH lands before catalogue installation',
      'customer runs deployment in their own account with explicit consent',
      'chatbot remains separate from private maintenance assistant and owner credentials'
    ]),
    consentKeys: Object.freeze(['scopeDecision', 'provisioningApproval', 'customerDeploymentConsent']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'The reviewed catalogue revision remains uninstalled; WS31 does not install, provision or call it.'
  }),
  Object.freeze({
    id: 'hosted-oauth-onboarding',
    label: 'Hosted OAuth onboarding and account connection',
    contracts: Object.freeze(['AGENTS.md hosted OAuth onboarding guardrail', 'distribution/release-matrix.json']),
    provider: 'GitHub/Cloudflare OAuth consent and hosted onboarding Worker',
    defaultState: 'not-live-verified-here',
    consentRequired: true,
    consentRequirements: Object.freeze([
      'real provider OAuth consent with owner-approved scopes',
      'production infrastructure and secrets owned by Domain/OAuth',
      'independent customer acceptance before any live onboarding claim',
      'no scope broadening or unilateral resource creation by agents'
    ]),
    consentKeys: Object.freeze(['oauthConsent', 'ownerApprovedScopes', 'independentCustomerAcceptance']),
    invokedByThisHandoff: false,
    providerCalls: false,
    externalSend: false,
    liveVerified: false,
    notes: 'Hosted OAuth onboarding is not claimed live by this handoff; owner-only evidence is not independent customer acceptance.'
  })
]);

// Feature flags/toggles and their safe defaults. WS31 reads and records these
// states; it never flips any flag.
export const WS31_FEATURE_FLAGS = Object.freeze([
  Object.freeze({
    id: 'native-site-spec-adapter',
    source: 'WS23 native site-spec adapter config',
    defaultState: 'disabled',
    allowedStates: Object.freeze(['disabled', 'opt-in-enabled-by-validated-config']),
    enabledByHandoff: false,
    ownerControlled: true,
    requiresOptIn: true,
    enablementRequirements: Object.freeze([
      'explicit validated config enabled:true with adapter native-site-spec',
      'owner approval of ADR-WS24-001 exact scope',
      'imported ZIP conversion remains refused and separate'
    ]),
    rollback: 'Omit or set enabled:false; default and import-time resolution stays disabled.'
  }),
  Object.freeze({
    id: 'contact-form-integration',
    source: 'WS28 contact integration config',
    defaultState: 'unconfigured',
    allowedStates: Object.freeze(['unconfigured', 'demo', 'configured']),
    enabledByHandoff: false,
    ownerControlled: true,
    requiresOptIn: true,
    enablementRequirements: Object.freeze([
      'explicit WS28 live config with provider customer-forms',
      'validated contactForm attachment, #89 limits and cost/privacy consent',
      'separate customer-owned Worker creation and live-evidence verification'
    ]),
    rollback: 'Remove or disable the WS28 config; unconfigured/demo states render no form and refuse submissions.'
  }),
  Object.freeze({
    id: 'optional-ai-brief-copy',
    source: 'WS25 optional AI policy',
    defaultState: 'manual-only',
    allowedStates: Object.freeze(['manual-only', 'opt-in-ai-when-configured']),
    enabledByHandoff: false,
    ownerControlled: true,
    requiresOptIn: true,
    enablementRequirements: Object.freeze([
      'explicit useAi:true for missing copy fields',
      'existing env.AI.run binding and validated SITE_AI_MODEL',
      'model output remains untrusted structured data validated before composition'
    ]),
    rollback: 'Stop passing useAi; manual brief adapter has no AI or provider dependency.'
  }),
  Object.freeze({
    id: 'm6-handoff-production-wiring',
    source: 'WS29/WS30/WS31 offline M6 slices',
    defaultState: 'offline-only-not-production-wired',
    allowedStates: Object.freeze(['offline-only-not-production-wired', 'separate-release-approval-required']),
    enabledByHandoff: false,
    ownerControlled: true,
    requiresOptIn: true,
    enablementRequirements: Object.freeze([
      'separate owner release decision after WS32 acceptance gate',
      'separate release issue for any route, Worker import, Wrangler key/binding, migration or release-matrix change',
      'production readiness blockers resolved or explicitly accepted by owner'
    ]),
    rollback: 'Revert the wiring patch and remove only owned WS31 directories; no production resource or data was created.'
  })
]);

export const WS31_ROLLBACK_PROCEDURE = Object.freeze({
  schema: WS31_ROLLBACK_SCHEMA,
  version: WS31_ROLLBACK_VERSION,
  notice:
    'Feature-flag and rollback procedure for the offline WS31 owner review handoff slice only. No production route, Worker import, Wrangler key/binding, D1 migration, provider resource, deployment, publication or release-matrix entry was created, so production rollback and data rollback are not required.',
  productionRollbackRequired: false,
  dataRollbackRequired: false,
  providerCleanupRequired: false,
  releaseMatrixTouched: false,
  preservesExistingBoundaries: true,
  steps: Object.freeze([
    Object.freeze({
      order: 1,
      id: 'confirm-defaults-and-no-production-effects',
      action: 'Confirm all WS31 feature flags remain at safe defaults (native adapter disabled, contact unconfigured, AI manual-only, M6 offline-only) and no route, Worker import, Wrangler key/binding, migration, provider call, deployment, publication or release-matrix edit exists.',
      paths: Object.freeze(['distribution/release-matrix.json', 'onboarding/wrangler.jsonc', 'onboarding/worker.mjs', 'packages/site-spec/src/router.mjs', 'packages/site-spec/config.mjs']),
      verification: 'node packages/site-spec/src/ws31-write/cli.js run --summary',
      destroysData: false
    }),
    Object.freeze({
      order: 2,
      id: 'disable-flags',
      action: 'If any flag is ever enabled in a separate approved change, restore its safe default first: remove/disable WS23 native adapter config, remove/disable WS28 contact config, stop passing WS25 useAi, and keep M6 slices offline.',
      paths: Object.freeze([
        'packages/site-spec/src/ws23-verify/adapter.js',
        'packages/site-spec/src/ws28-contact/adapter.js',
        'packages/site-spec/src/ws25-approved/adapter.js'
      ]),
      verification: 'node packages/site-spec/src/ws23-verify/cli.js adapter && node packages/site-spec/src/ws28-contact/cli.js config --help',
      destroysData: false
    }),
    Object.freeze({
      order: 3,
      id: 'revert-wiring-patch',
      action: 'Revert the WS31 wiring patch if applied: remove the ws31 re-export from src/index.mjs, ./ws31 export and ws31 script from package.json, ws31-write allowlist addition, skeleton export/script expectation, docs/M6_WEBSITE_WIRING.md and tests/m6-website-wiring-check.mjs. Keep WS29/WS30 wiring decisions with their owners.',
      paths: Object.freeze([
        'packages/site-spec/src/index.mjs',
        'packages/site-spec/package.json',
        'packages/site-spec/src/ws10-independent/review.mjs',
        'packages/site-spec/test/scaffold/skeleton.test.mjs',
        'docs/M6_WEBSITE_WIRING.md',
        'tests/m6-website-wiring-check.mjs'
      ]),
      verification: 'node --test packages/site-spec/test/scaffold/skeleton.test.mjs tests/m2-engine-wiring-check.mjs tests/m4-website-wiring-check.mjs tests/m5-website-wiring-check.mjs',
      destroysData: false
    }),
    Object.freeze({
      order: 4,
      id: 'remove-owned-slice',
      action: 'If abandoning WS31 entirely, remove only the two WS31-owned directories and any brand-new local handoff output directory. All removal is reversible from Git history and touches no shared or production file.',
      paths: Object.freeze([
        'packages/site-spec/src/ws31-write',
        'packages/site-spec/test/ws31-write'
      ]),
      verification: 'test ! -e packages/site-spec/src/ws31-write && test ! -e packages/site-spec/test/ws31-write',
      destroysData: false
    }),
    Object.freeze({
      order: 5,
      id: 'verify-existing-boundaries',
      action: 'Confirm existing M6 evidence stays reproducible (WS29 integration QA, WS30 adversarial review), the release matrix SHA-256 is unchanged (c91e5e5902ccdae0d94cbf1307af9467c7a0715972e0da537dc703c42f0f1f40), and install/onboarding behavior is unchanged.',
      paths: Object.freeze(['distribution/release-matrix.json']),
      verification: 'node --test packages/site-spec/test/ws29-integration/*.test.mjs packages/site-spec/test/ws30-independent/*.test.mjs packages/site-spec/test/ws31-write/*.test.mjs',
      destroysData: false
    })
  ]),
  verificationCommands: Object.freeze([
    'node packages/site-spec/src/ws31-write/cli.js run --summary',
    'node --test packages/site-spec/test/ws31-write/*.test.mjs',
    'node --test packages/site-spec/test/ws30-independent/*.test.mjs',
    'node --test packages/site-spec/test/ws29-integration/*.test.mjs',
    'npm --prefix packages/site-spec test',
    'npm test',
    'npm run qa:distribution',
    'node packages/site-spec/test/ws22-independent/performance-qa.mjs'
  ])
});

// Honest production readiness blockers. These are expected, always-present
// facts for this offline handoff; resolution requires separate owner decisions.
export const WS31_PRODUCTION_BLOCKERS = Object.freeze([
  Object.freeze({
    code: 'owner_acceptance_missing',
    area: 'WS32 acceptance gate',
    severity: 'blocking',
    summary: 'Owner acceptance gate WS32 has not recorded a decision bound to this exact handoff digest and commit.',
    requiredBeforeProduction: true,
    ownerAction: 'Review the exact artifact/designs in WS32 and record an owner decision; do not auto-promote.'
  }),
  Object.freeze({
    code: 'production_wiring_absent',
    area: 'production runtime',
    severity: 'blocking',
    summary: 'WS23-WS31 slices are offline libraries/CLIs only; no production route, Worker import, Wrangler key/binding, config entry or D1 migration wires them into hosted onboarding.',
    requiredBeforeProduction: true,
    ownerAction: 'Open a separate release issue if production integration is desired; it requires its own review and deployment approval.'
  }),
  Object.freeze({
    code: 'native_adapter_default_disabled',
    area: 'WS23/WS24 adapter',
    severity: 'blocking',
    summary: 'The opt-in native site-spec adapter is disabled by default and ADR-WS24-001 scope approval has not been recorded by the owner in this checkout.',
    requiredBeforeProduction: true,
    ownerAction: 'Approve the exact ADR scope and supply explicit validated opt-in configuration in a separately approved change.'
  }),
  Object.freeze({
    code: 'contact_live_submission_not_wired',
    area: 'WS28 contact integration',
    severity: 'blocking',
    summary: 'Contact integration is unconfigured by default and mock/demo only; actual Worker creation, live submission delivery and provider verification are not wired or verified here.',
    requiredBeforeProduction: true,
    ownerAction: 'Complete #88/#89 consent and limits, create a customer-owned Worker in a separate approved pilot, and record consented live evidence.'
  }),
  Object.freeze({
    code: 'hosted_oauth_not_live_verified',
    area: 'hosted onboarding OAuth',
    severity: 'blocking',
    summary: 'Hosted OAuth onboarding is not claimed live and has no real consent, production infrastructure or independent customer acceptance evidence in this handoff.',
    requiredBeforeProduction: true,
    ownerAction: 'Domain/OAuth owns provider permissions, secrets and production signoff; obtain independent customer acceptance before live claims.'
  }),
  Object.freeze({
    code: 'independent_customer_acceptance_missing',
    area: 'owner/customer acceptance',
    severity: 'blocking',
    summary: 'No independent customer has accepted; an owner disposable pilot is only proposed after WS32 signoff and never counts as independent customer acceptance.',
    requiredBeforeProduction: true,
    ownerAction: 'Sign off WS32 first; if desired, run the separate proposed disposable pilot and then a separate independent-customer acceptance issue.'
  }),
  Object.freeze({
    code: 'browser_evidence_limited',
    area: 'browser/accessibility QA',
    severity: 'blocking',
    summary: 'WS29 real-browser keyboard/layout check is opt-in Chromium only with no axe-core audit; WS21 evidence is bundled-demo evidence and is not WCAG certification or production-hosted verification.',
    requiredBeforeProduction: true,
    ownerAction: 'Run approved browser/axe checks against the exact production target in a separately approved release process.'
  }),
  Object.freeze({
    code: 'm2_m4_owner_approval_pending',
    area: 'M2/M4 owner acceptance',
    severity: 'blocking',
    summary: 'WS23 records M2 and M4 acceptance as owner-pending: no WS10 proof/owner acceptance or M4 owner release approval record is committed in this checkout.',
    requiredBeforeProduction: true,
    ownerAction: 'Record separate owner approval records bound to the exact reviewed commit/proof/handoff digests if promoting beyond review.'
  }),
  Object.freeze({
    code: 'performance_evidence_loopback_only',
    area: 'performance evidence',
    severity: 'blocking',
    summary: 'Recorded Lighthouse evidence (WS22) is loopback mobile simulated-throttling on bundled demos and WS31 timings are local in-process observations; neither is production hosting or device performance acceptance.',
    requiredBeforeProduction: true,
    ownerAction: 'Measure the approved production target under recorded conditions before making any performance claim.'
  }),
  Object.freeze({
    code: 'archive_provenance_unsigned',
    area: 'export provenance',
    severity: 'blocking',
    summary: 'Standalone archive SHA-256 hashes prove byte consistency, not signed origin or single-use delivery; WS30 notes the offline export gate has no single-use ledger.',
    requiredBeforeProduction: true,
    ownerAction: 'If signed provenance or exactly-once delivery is required, approve a separate design and security review.'
  })
]);

export const WS31_PILOT_PROPOSAL = Object.freeze({
  schema: WS31_PILOT_SCHEMA,
  version: WS31_PILOT_VERSION,
  status: 'proposed-awaiting-owner-signoff',
  ownerControlled: true,
  disposableOnly: true,
  startsAutomatically: false,
  started: false,
  requiresOwnerSignoff: true,
  signoffGate: 'WS32 owner acceptance gate bound to this exact handoffDigest and commit',
  preconditions: Object.freeze([
    'WS32 owner has reviewed the exact handoff digest, commit, examples, reports, consent and blockers',
    'owner records explicit approval of a separate disposable pilot issue/plan',
    'owner-owned disposable accounts/resources only; no customer or production data',
    'explicit removal/cleanup plan and spend ceiling approved before any provider action'
  ]),
  scope: Object.freeze([
    'manual offline WS25 brief -> WS26 exact preview review on owner-owned disposable inputs',
    'WS27 standalone source/static export and clean local build review',
    'optional offline WS28 demo/unconfigured contact rendering review without sending or Worker creation',
    'WS29/WS30/WS31 command reruns at the exact approved commit with recorded evidence'
  ]),
  prohibited: Object.freeze([
    'starting, deploying, publishing or provisioning without separate explicit owner approval',
    'production deployment, DNS/MX changes, spend, paid services or unrestricted provider calls',
    'broadening OAuth scopes or storing central customer credentials',
    'treating an owner disposable run as independent customer acceptance',
    'editing distribution/release-matrix.json or claiming general availability'
  ]),
  successCriteria: Object.freeze([
    'every approved command exits 0 at the exact approved commit',
    'preview/source example hashes match the handoff and fresh clean build',
    'no unexpected network, provider, export-sink or mutation side effect is observed',
    'all refusals for stale/malformed/untrusted evidence leave protected callbacks uncalled',
    'any disposable resource created under separate approval is removed and receipted'
  ]),
  cleanupAndRollback: Object.freeze([
    'remove only owner-owned disposable resources created under the separate approval',
    'revert the approved wiring patch or keep slices offline; no production rollback or data rollback is required',
    'confirm release matrix SHA-256 and existing boundary files are unchanged'
  ]),
  evidenceToRecord: Object.freeze([
    'exact commit and handoff digest verified at run start',
    'command lines, exit codes and output digests for the approved pilot plan',
    'cleanup/removal receipts for any separately approved disposable resource',
    'explicit owner signoff notes and any deviations from the approved plan'
  ])
});

export const WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL = Object.freeze({
  schema: WS31_ACCEPTANCE_SCHEMA,
  version: WS31_ACCEPTANCE_VERSION,
  status: 'proposed-only-after-owner-signoff-and-pilot',
  requiresOwnerSignoff: true,
  requiresSeparateReleaseIssue: true,
  independentCustomerRequired: true,
  ownerPilotDoesNotCount: true,
  startsAutomatically: false,
  scheduled: false,
  started: false,
  preconditions: Object.freeze([
    'WS32 owner acceptance gate decision recorded for the exact handoff digest and commit',
    'owner-controlled disposable pilot completed, reviewed and cleaned up if the owner chooses to run one',
    'separate release issue created and approved for independent customer acceptance',
    'consenting independent customer with owned accounts and explicit scope/consent'
  ]),
  consentRequirements: Object.freeze([
    'informed independent customer consent for the exact scope and data handling',
    'customer-owned GitHub/Cloudflare/provider accounts and explicit provider OAuth consent',
    'no provider credentials exposed to agents; no central customer credential storage',
    'separate consent for any spend, publication, DNS/MX, analytics or contact-form delivery'
  ]),
  exitCriteria: Object.freeze([
    'independent customer completes the approved tasks without operator acting for them',
    'recorded evidence is redacted and bound to exact commit, artifacts and digests',
    'no unresolved blocking defect or privacy/ownership violation remains',
    'owner records a separate release decision; matrix/availability changes stay out of WS31'
  ]),
  evidenceToRecord: Object.freeze([
    'independent customer acceptance record with explicit consent and date',
    'exact artifact/commit digests, command outputs and any limitations or exceptions',
    'separation statement confirming owner-only evidence was not counted as independent acceptance'
  ])
});

export const WS31_VERIFICATION_COMMANDS = Object.freeze([
  'node --test packages/site-spec/test/ws31-write/*.test.mjs',
  'node packages/site-spec/src/ws31-write/cli.js run --summary',
  'node packages/site-spec/src/ws31-write/cli.js run --out <new-directory>',
  'node packages/site-spec/src/ws31-write/cli.js verify --out <bundle-directory>',
  'node --test packages/site-spec/test/ws30-independent/*.test.mjs',
  'node --test packages/site-spec/test/ws29-integration/*.test.mjs',
  'npm --prefix packages/site-spec test',
  'npm test',
  'npm run qa:distribution',
  'node packages/site-spec/test/ws22-independent/performance-qa.mjs'
]);

export const WS31_LIMITATIONS = Object.freeze([
  'Offline owner review handoff only: no owner acceptance, pilot start, deployment, publication, provider call, form send, spend or OAuth scope change is performed or claimed.',
  'WS29/WS30/WS31 evidence is offline and reproducibility-oriented; it is not live-service acceptance, WCAG certification, production performance evidence or signed archive origin.',
  'Preview/source examples use fictional bundled fixtures and brand-new local output directories only; no hosted CI rerun or independent customer acceptance is established.',
  'Performance measurements in this handoff are local Node in-process observations plus validated recorded M4 loopback Lighthouse evidence, not production hosting measurements.',
  'The handoff proposes a separate owner-controlled disposable pilot and independent customer acceptance only after owner signoff; it never starts or schedules them automatically.',
  'distribution/release-matrix.json is read-only and hashed; no release matrix, route, Worker, Wrangler config, D1 migration or production behavior was changed.'
]);

export const WS31_CONTRACT = Object.freeze({
  schema: WS31_SCHEMA,
  version: WS31_VERSION,
  status: WS31_SCOPE.implementationStatus,
  approvedScope: WS31_APPROVED_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Write owner review handoff: registry/CLI/docs, preview and generated source examples, compatibility and performance reports, external integrations requiring consent, feature-flag/rollback procedure, production readiness blockers and exact commit. Propose separate owner-controlled disposable pilot and independent customer acceptance only after signoff. Do not change release matrix.',
  notice: WS31_NOTICE,
  scope: WS31_SCOPE,
  deliverables: WS31_DELIVERABLES,
  limits: WS31_LIMITS,
  errorCodes: WS31_ERROR_CODES,
  requiredCompatibilityChecks: WS31_REQUIRED_COMPATIBILITY_CHECKS,
  requiredPerformanceMeasurements: WS31_REQUIRED_PERFORMANCE_MEASUREMENTS,
  recordedM4Performance: WS31_RECORDED_M4_PERFORMANCE,
  externalIntegrations: WS31_EXTERNAL_INTEGRATIONS,
  featureFlags: WS31_FEATURE_FLAGS,
  rollback: WS31_ROLLBACK_PROCEDURE,
  productionBlockers: WS31_PRODUCTION_BLOCKERS,
  pilotProposal: WS31_PILOT_PROPOSAL,
  independentAcceptanceProposal: WS31_INDEPENDENT_ACCEPTANCE_PROPOSAL,
  limitations: WS31_LIMITATIONS
});

// Proposed wiring patch for the wiring stream. WS31 edits no shared file.
export const WS31_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS31 owner review handoff slice after the existing WS28 export (alongside the M6 WS29/WS30 re-exports from their own patches).',
    before: "export * from './ws28-contact/index.js';\n",
    after: "export * from './ws28-contact/index.js';\nexport * from './ws29-integration/index.js';\nexport * from './ws30-independent/review.js';\nexport * from './ws31-write/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS31 export and scoped offline CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws28": "./src/ws28-contact/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws28": "node ./src/ws28-contact/cli.js"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws28": "./src/ws28-contact/index.js",',
      '    "./ws29": "./src/ws29-integration/index.js",',
      '    "./ws30": "./src/ws30-independent/review.js",',
      '    "./ws31": "./src/ws31-write/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws28": "node ./src/ws28-contact/cli.js",',
      '    "ws29": "node ./src/ws29-integration/cli.js",',
      '    "ws31": "node ./src/ws31-write/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed M5/M6 .js ESM allowlist with ws29-integration, ws30-independent and ws31-write without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws29-integration\\/[a-z0-9-]+\\.js|\\.\\.\\/ws29-integration\\/[a-z0-9-]+\\.js|\\.\\/ws30-independent\\/[a-z0-9-]+\\.js|\\.\\.\\/ws30-independent\\/[a-z0-9-]+\\.js|\\.\\/ws31-write\\/[a-z0-9-]+\\.js|\\.\\.\\/ws31-write\\/[a-z0-9-]+\\.js|'
  }),
  Object.freeze({
    file: 'packages/site-spec/test/scaffold/skeleton.test.mjs',
    action: 'replace',
    what: 'Update the exact package exports/scripts expectation and wired-slice export list for M6 WS29/WS30/WS31 once the wiring stream applies the package manifest patch.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'docs/M6_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Record the M6 WS29 integration QA, WS30 adversarial review and WS31 owner review handoff entries, CLI usage, evidence, owner review checklist and verification commands; link the generated owner handoff artifacts.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m6-website-wiring-check.mjs',
    action: 'create',
    what: 'Guard the M6 export/script wiring through the existing root tests/*-check.mjs npm test glob and prove no route/Worker/Wrangler/migration/dependency/release-matrix change.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws31-write/*.test.mjs.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'distribution/release-matrix.json',
    action: 'none',
    what: 'WS31 must not change the release matrix; it only records and verifies its read-only SHA-256 digest.',
    before: null,
    after: null
  })
]);

export const WS31_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws31-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws31-write/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws31-write/*.test.mjs',
    'node packages/site-spec/src/ws31-write/cli.js run --summary',
    'npm --prefix packages/site-spec test',
    'npm test',
    'npm run qa:distribution'
  ])
});
