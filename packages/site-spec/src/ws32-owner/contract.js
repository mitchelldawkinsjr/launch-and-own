// WS32 owner acceptance gate contract (M6 hub #313, work thread #421).
//
// Pure data/constants. No Node built-ins, filesystem writes, network calls,
// provider bindings, publication actions, deployment, spend, OAuth scope
// changes or release-matrix edits live in this file. WS32 is the offline owner
// acceptance gate over the exact WS31 owner review handoff: it reviews the
// exact artifact and original M0-M4 designs, confirms customer ownership and
// rollback, records a separate owner-supplied decision and never
// auto-promotes, deploys, incurs spend or broadens OAuth scopes.

export const WS32_SCHEMA = 'launch-and-own/ws32-owner-acceptance-gate';
export const WS32_VERSION = 1;
export const WS32_REVIEW_SCHEMA = 'launch-and-own/ws32-owner-review';
export const WS32_REVIEW_VERSION = 1;
export const WS32_DESIGN_REVIEW_SCHEMA = 'launch-and-own/ws32-original-design-review';
export const WS32_DESIGN_REVIEW_VERSION = 1;
export const WS32_OWNERSHIP_SCHEMA = 'launch-and-own/ws32-customer-ownership-review';
export const WS32_OWNERSHIP_VERSION = 1;
export const WS32_ROLLBACK_REVIEW_SCHEMA = 'launch-and-own/ws32-rollback-review';
export const WS32_ROLLBACK_REVIEW_VERSION = 1;
export const WS32_OWNER_DECISION_SCHEMA = 'launch-and-own/ws32-owner-decision';
export const WS32_OWNER_DECISION_VERSION = 1;
export const WS32_DECISION_RECORD_SCHEMA = 'launch-and-own/ws32-owner-decision-record';
export const WS32_DECISION_RECORD_VERSION = 1;
export const WS32_RELEASE_ISSUE_SCHEMA = 'launch-and-own/ws32-separate-release-issue-request';
export const WS32_RELEASE_ISSUE_VERSION = 1;
export const WS32_VALIDATION_SCHEMA = 'launch-and-own/ws32-validation';
export const WS32_VALIDATION_VERSION = 1;
export const WS32_CLI_SCHEMA = 'launch-and-own/ws32-cli';
export const WS32_CLI_VERSION = 1;
export const WS32_RECORD_WRITE_SCHEMA = 'launch-and-own/ws32-record-write';
export const WS32_RECORD_WRITE_VERSION = 1;
export const WS32_WIRING_PATCH_SCHEMA = 'launch-and-own/ws32-wiring-patch';
export const WS32_WIRING_PATCH_VERSION = 1;

export const WS32_NOTICE =
  'WS32 is an offline owner acceptance gate over the exact WS31 owner review handoff. It reviews the exact artifact and original designs, confirms customer ownership and rollback, and records a separate owner-supplied decision. It does not auto-promote, deploy, publish, provision, call a provider, incur spend, broaden OAuth scopes, start a pilot or edit distribution/release-matrix.json. A separate release issue is only drafted when the owner explicitly requests it and is never created by WS32.';

export const WS32_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';
export const WS32_DECISION_SCOPE = 'M6-website-release-acceptance';
export const WS32_HUB_ISSUE = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
export const WS32_WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/421';
export const WS32_REPOSITORY = 'mitchelldawkinsjr/launch-and-own';
export const WS32_RELEASE_MATRIX_PATH = 'distribution/release-matrix.json';
export const WS32_WS31_HANDOFF_DOC = 'packages/site-spec/src/ws31-write/README.md';

export const WS32_DECISION_NOTICE =
  'WS32 owner decision records a separate owner-supplied decision for the exact WS31 artifact, exact commit and exact WS32 review digest only. It is not deployment, publication, spend, OAuth scope approval, pilot start or live-service acceptance; an approved decision still does not auto-promote anything.';

export const WS32_RECORD_NOTICE =
  'WS32 decision record packages the exact review and the separate owner-supplied decision offline. It drafted no deployment, publication, provider call, spend, OAuth scope change, pilot start, release-matrix edit or release issue; any release issue draft exists only because the owner explicitly requested it and must be filed manually by the owner.';

export const WS32_SCOPE = Object.freeze({
  milestone: 'M6 — Independent integration QA and release acceptance (no deployment)',
  hubIssue: WS32_HUB_ISSUE,
  workThread: WS32_WORK_THREAD,
  workstream: 'WS32 — owner acceptance gate: review exact artifact and original designs, confirm customer ownership and rollback, record decisions without auto-promotion, deployment, spend or OAuth scope broadening',
  approvedScope: WS32_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-owner-acceptance-gate',
  productionWired: false,
  productionSideEffects: false,
  deploymentImplemented: false,
  publicationImplemented: false,
  providerCalls: false,
  spend: false,
  oauthScopeChanges: false,
  releaseMatrixChanged: false,
  autoPromotion: false,
  pilotStarted: false,
  releaseIssueCreated: false
});

export const WS32_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws32-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws11-confirm@1',
    'ws17-registry@1',
    'ws18-industry@1',
    'ws19-multi@1',
    'ws23-verify@1',
    'ws27-standalone@1',
    'ws29-integration@1',
    'ws30-independent@1',
    'ws31-write@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none; WS32 reads the existing WS31 artifact and live original-design modules without adding a build step',
  pureCoreNodeBuiltins: false,
  nodeOnlyAdapters: Object.freeze(['./runner.js', './recorder.js', './verify.js', './cli.js']),
  networkRequired: false,
  centralServicesRequired: false,
  providerCalls: 'none',
  publicationActions: false,
  deploymentActions: false,
  spendActions: false,
  oauthScopeChanges: false,
  releaseIssueCreation: false,
  routesChanged: false,
  hostedChanges: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false
});

export const WS32_LIMITS = Object.freeze({
  maxReviewBytes: 1024 * 1024,
  maxReviewMarkdownBytes: 256 * 1024,
  maxDecisionBytes: 64 * 1024,
  maxDecisionRecordBytes: 2 * 1024 * 1024,
  maxNotesChars: 2000,
  maxReviewerChars: 120,
  maxRoleChars: 120
});

export const WS32_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  unknownCommand: 'unknown_command',
  artifactRequired: 'artifact_required',
  artifactConflict: 'artifact_conflict',
  outputRequired: 'output_required',
  outputExists: 'output_exists',
  outputParentMissing: 'output_parent_missing',
  outputWriteFailed: 'output_write_failed',
  invalidReview: 'invalid_review',
  invalidOwnerDecision: 'invalid_owner_decision',
  invalidDecisionRecord: 'invalid_decision_record',
  staleCommit: 'stale_commit',
  staleMatrixDigest: 'stale_matrix_digest',
  staleHandoffDigest: 'stale_handoff_digest',
  staleReviewDigest: 'stale_review_digest',
  staleOrSubstitutedReview: 'stale_or_substituted_review',
  artifactInvalid: 'artifact_invalid',
  bundleInvalid: 'bundle_invalid',
  bundleFileMissing: 'bundle_file_missing',
  bundleFileMismatch: 'bundle_file_mismatch',
  gitCommitUnavailable: 'git_commit_unavailable',
  dirtyWorktree: 'dirty_worktree',
  fetchForbidden: 'fetch_forbidden',
  unexpectedError: 'unexpected_error'
});

export const WS32_DELIVERABLES = Object.freeze([
  Object.freeze({
    id: 'exact-artifact-review',
    title: 'Exact WS31 artifact review',
    section: 'artifact',
    description: 'Bind the exact WS31 handoff digest, exact commit, registry digest, release-matrix digest, preview/source/static hashes and optional bundle manifest verification into one review digest.'
  }),
  Object.freeze({
    id: 'original-design-review',
    title: 'Original design review',
    section: 'originalDesigns',
    description: 'Compare the exact artifact against live WS2/WS4/WS11/WS18 original presets, 63-token contract, appearance direction, industry preset designs and preview token usage.'
  }),
  Object.freeze({
    id: 'customer-ownership-confirmation',
    title: 'Customer ownership confirmation',
    section: 'customerOwnership',
    description: 'Confirm the generated source and static output are customer-owned, self-contained, zero-dependency and free of central runtime, provider credential or fixture-identity dependencies.'
  }),
  Object.freeze({
    id: 'rollback-confirmation',
    title: 'Rollback confirmation',
    section: 'rollback',
    description: 'Confirm safe default flags, intact WS31 rollback procedure, live WS23 rollback/adapter posture, narrow WS32 own rollback boundary and unchanged release matrix.'
  }),
  Object.freeze({
    id: 'owner-decision-record',
    title: 'Owner decision record',
    section: 'decision',
    description: 'Validate a separate owner-supplied approved/changes-requested/rejected decision bound to the exact artifact, commit and review digest and record it in a brand-new output directory only.'
  }),
  Object.freeze({
    id: 'no-auto-promotion',
    title: 'No auto-promotion, deployment, spend or OAuth scope change',
    section: 'effects',
    description: 'Record explicit false flags for promotion, deployment, publication, provisioning, provider calls, spend, OAuth scope broadening, pilot start, release-matrix change and issue creation.'
  }),
  Object.freeze({
    id: 'owner-requested-release-issue',
    title: 'Separate release issue only on explicit owner request',
    section: 'releaseIssue',
    description: 'When and only when the owner decision sets requestSeparateReleaseIssue:true (approved decisions only), draft a separate release issue request with created:false and no provider/GitHub call.'
  })
]);

export const WS32_ORIGINAL_DESIGN_SOURCES = Object.freeze([
  'WS2-DEFINE@1',
  'WS4-DESIGN-SYSTEM@1',
  'WS11-APPEARANCE@1',
  'WS17-REGISTRY@1',
  'WS18-INDUSTRY@1',
  'WS19-MULTI@1'
]);

export const WS32_DESIGN_CHECK_IDS = Object.freeze([
  'original-presets-and-tokens-live',
  'registry-catalog-matches-original-designs',
  'preview-uses-original-design-tokens',
  'industry-preset-designs-match'
]);

export const WS32_OWNERSHIP_CHECK_IDS = Object.freeze([
  'source-archive-is-customer-owned',
  'static-output-is-self-contained',
  'no-central-runtime-or-provider-dependency',
  'fixture-privacy-and-provenance-limits-honest'
]);

export const WS32_ROLLBACK_CHECK_IDS = Object.freeze([
  'feature-flags-remain-safe-defaults',
  'ws31-rollback-procedure-intact',
  'ws32-rollback-boundary-safe',
  'no-production-spend-oauth-or-release-matrix-effects',
  'live-ws23-rollback-and-adapter-posture'
]);

export const WS32_OWNER_DECISION_CONTRACT = Object.freeze({
  schema: WS32_OWNER_DECISION_SCHEMA,
  version: WS32_OWNER_DECISION_VERSION,
  scope: WS32_DECISION_SCOPE,
  notice: WS32_DECISION_NOTICE,
  decisions: Object.freeze(['approved', 'changes-requested', 'rejected']),
  requiredRecordFields: Object.freeze([
    'schema',
    'version',
    'notice',
    'scope',
    'reviewer',
    'role',
    'decision',
    'recordedAt',
    'exactCommit',
    'handoffDigest',
    'reviewDigest',
    'requestSeparateReleaseIssue',
    'notes'
  ]),
  ownerGate:
    'Only a real owner reviewer/role, a YYYY-MM-DD date, a supported decision, exact matching exactCommit, handoffDigest and reviewDigest, and an explicit boolean requestSeparateReleaseIssue pass. ' +
    'Verification never creates a decision, never fabricates approval and accepts no callbacks or accessors. Even an approved decision does not promote, deploy, spend or broaden OAuth scopes.',
  callbackPolicy: 'Verification accepts no provider, export, file-write, network or mutation callback and pure validation writes nothing.'
});

export const WS32_RELEASE_ISSUE_POLICY = Object.freeze({
  automaticCreation: false,
  onlyWhenOwnerExplicitlyRequests: true,
  requiresApprovedDecision: true,
  createsIssue: false,
  providerCalls: false,
  networkRequired: false,
  manualFilingRequired: true,
  scope: 'Separate release follow-up for the exact owner-reviewed artifact; production wiring, optional disposable pilot and independent customer acceptance each require separate explicit owner approval and never change availability automatically.',
  prohibited: Object.freeze([
    'auto-creating a GitHub issue, PR, deployment, release or comment',
    'auto-promoting the release matrix or claiming general availability from WS32',
    'broadening OAuth scopes or requesting provider credentials',
    'incurring spend, provisioning resources or starting a pilot',
    'starting independent customer acceptance or counting owner evidence as independent acceptance'
  ])
});

export const WS32_EFFECTS_POLICY = Object.freeze({
  autoPromoted: false,
  deployed: false,
  published: false,
  provisioned: false,
  providerCalls: false,
  spend: false,
  oauthScopesBroadened: false,
  oauthScopeChanges: false,
  pilotStarted: false,
  releaseMatrixChanged: false,
  releaseIssueCreated: false,
  productionWired: false,
  filesWrittenOutsideNewOutputDirectory: false,
  existingFilesModified: false
});

export const WS32_ROLLBACK_PLAN = Object.freeze({
  schema: WS32_SCHEMA + ':rollback-plan',
  version: 1,
  notice:
    'Rollback plan for the offline WS32 owner acceptance gate slice only. No production resource, provider resource, credential, spend, OAuth scope, D1 migration, deployment, publication or release-matrix entry was created, and no decision auto-promotes anything.',
  productionRollbackRequired: false,
  dataRollbackRequired: false,
  providerCleanupRequired: false,
  releaseMatrixTouched: false,
  autoPromotionRequired: false,
  preservesExistingBoundaries: true,
  removesOnlyOwnedPaths: true,
  steps: Object.freeze([
    Object.freeze({
      order: 1,
      id: 'confirm-no-production-effects',
      action: 'Confirm all WS32 effects remain false (no promotion, deployment, publication, provisioning, provider call, spend, OAuth scope change, pilot start, release issue creation or release-matrix edit) and all feature flags remain at safe defaults. This step only reads the release matrix, Wrangler config, Worker, router and site-spec config; it mutates nothing.',
      paths: Object.freeze([
        'packages/site-spec/src/ws32-owner/contract.js'
      ]),
      verification: 'node packages/site-spec/src/ws32-owner/cli.js review --bundle <ws31-bundle-directory>',
      destroysData: false
    }),
    Object.freeze({
      order: 2,
      id: 'reverse-wiring-patch',
      action: 'Revert the WS32 wiring patch if applied: remove the ws32 re-export, ./ws32 export and ws32 script, ws32-owner allowlist addition, skeleton expectation, M6 wiring record update and root wiring check update. Keep WS29/WS30/WS31 wiring with their owners.',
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
      order: 3,
      id: 'remove-owned-slice-and-local-outputs',
      action: 'If abandoning WS32 entirely, remove only the two WS32-owned directories and any brand-new local review/decision output directories created by the owner. Removal is reversible from Git history and touches no shared or production data.',
      paths: Object.freeze([
        'packages/site-spec/src/ws32-owner',
        'packages/site-spec/test/ws32-owner'
      ]),
      verification: 'test ! -e packages/site-spec/src/ws32-owner && test ! -e packages/site-spec/test/ws32-owner',
      destroysData: false
    }),
    Object.freeze({
      order: 4,
      id: 'verify-existing-boundaries-and-matrix',
      action: 'Confirm existing M6 evidence stays reproducible (WS29 integration QA, WS30 adversarial review, WS31 owner review handoff), the release matrix SHA-256 is unchanged and no owner decision was auto-promoted. Verification only reads the release matrix and boundaries.',
      paths: Object.freeze([
        'packages/site-spec/src/ws32-owner',
        'packages/site-spec/test/ws32-owner'
      ]),
      verification: 'node --test packages/site-spec/test/ws29-integration/*.test.mjs packages/site-spec/test/ws30-independent/*.test.mjs packages/site-spec/test/ws31-write/*.test.mjs packages/site-spec/test/ws32-owner/*.test.mjs',
      destroysData: false
    })
  ]),
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws32-owner/*.test.mjs',
    'node packages/site-spec/src/ws32-owner/cli.js --help',
    'node --test packages/site-spec/test/ws31-write/*.test.mjs',
    'node --test packages/site-spec/test/ws30-independent/*.test.mjs',
    'node --test packages/site-spec/test/ws29-integration/*.test.mjs',
    'npm --prefix packages/site-spec test',
    'npm test',
    'npm run qa:distribution'
  ])
});

export const WS32_LIMITATIONS = Object.freeze([
  'Offline owner acceptance gate only: it does not auto-promote, deploy, publish, provision, call a provider, incur spend, broaden OAuth scopes, start a pilot, create a release issue or edit distribution/release-matrix.json.',
  'The owner decision record is an unsigned local JSON artifact; WS32 validates exact bindings, reviewer/role/date text and safe content, but who wrote the file must be confirmed by the owner process that supplies it.',
  'Even an approved owner decision is offline acceptance of the exact reviewed artifact only; production wiring, rollback execution, pilot start and independent customer acceptance remain separate owner decisions/issues.',
  'Customer ownership is confirmed from the exact offline WS27-generated source/static evidence and zero-dependency manifest; archive SHA-256 hashes prove byte consistency, not signed origin or single-use delivery.',
  'A release issue request is a local draft created only when the owner explicitly sets requestSeparateReleaseIssue:true on an approved decision; WS32 performs no GitHub/API/network call and files nothing.',
  'A green gate or recorded decision is not deployment, live-service acceptance, WCAG certification or production performance evidence.'
]);

export const WS32_CONTRACT = Object.freeze({
  schema: WS32_SCHEMA,
  version: WS32_VERSION,
  status: WS32_SCOPE.implementationStatus,
  approvedScope: WS32_APPROVED_SCOPE,
  decisionScope: WS32_DECISION_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Owner acceptance gate: review exact WS31 artifact and original designs, confirm customer ownership and rollback; record separate owner decisions without auto-promoting, deploying, incurring spend or broadening OAuth scopes. Follow up with a separate release issue only if the owner requests it and never create the issue automatically.',
  notice: WS32_NOTICE,
  scope: WS32_SCOPE,
  deliverables: WS32_DELIVERABLES,
  designSources: WS32_ORIGINAL_DESIGN_SOURCES,
  designCheckIds: WS32_DESIGN_CHECK_IDS,
  ownershipCheckIds: WS32_OWNERSHIP_CHECK_IDS,
  rollbackCheckIds: WS32_ROLLBACK_CHECK_IDS,
  ownerDecision: WS32_OWNER_DECISION_CONTRACT,
  releaseIssuePolicy: WS32_RELEASE_ISSUE_POLICY,
  effects: WS32_EFFECTS_POLICY,
  rollback: WS32_ROLLBACK_PLAN,
  limits: WS32_LIMITS,
  errorCodes: WS32_ERROR_CODES,
  limitations: WS32_LIMITATIONS
});

// Proposed wiring patch for the wiring stream. WS32 edits no shared file.
export const WS32_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS32 owner acceptance gate after the M6 WS29/WS30/WS31 re-exports.',
    before: "export * from './ws28-contact/index.js';\n",
    after: "export * from './ws28-contact/index.js';\nexport * from './ws29-integration/index.js';\nexport * from './ws30-independent/review.js';\nexport * from './ws31-write/index.js';\nexport * from './ws32-owner/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS32 export and scoped offline CLI script without adding dependencies or workspaces.',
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
      '    "./ws31": "./src/ws31-write/index.js",',
      '    "./ws32": "./src/ws32-owner/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws28": "node ./src/ws28-contact/cli.js",',
      '    "ws29": "node ./src/ws29-integration/cli.js",',
      '    "ws31": "node ./src/ws31-write/cli.js",',
      '    "ws32": "node ./src/ws32-owner/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed M5/M6 .js ESM allowlist with ws29-integration, ws30-independent, ws31-write and ws32-owner without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws29-integration\\/[a-z0-9-]+\\.js|\\.\\.\\/ws29-integration\\/[a-z0-9-]+\\.js|\\.\\/ws30-independent\\/[a-z0-9-]+\\.js|\\.\\.\\/ws30-independent\\/[a-z0-9-]+\\.js|\\.\\/ws31-write\\/[a-z0-9-]+\\.js|\\.\\.\\/ws31-write\\/[a-z0-9-]+\\.js|\\.\\/ws32-owner\\/[a-z0-9-]+\\.js|\\.\\.\\/ws32-owner\\/[a-z0-9-]+\\.js|'
  }),
  Object.freeze({
    file: 'packages/site-spec/test/scaffold/skeleton.test.mjs',
    action: 'replace',
    what: 'Update the exact package exports/scripts expectation and wired-slice export list for M6 WS29-WS32 once the wiring stream applies the package manifest patch.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'docs/M6_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Record the M6 WS29 integration QA, WS30 adversarial review, WS31 owner review handoff and WS32 owner acceptance gate entries, CLI usage, review/decision/output bundle contents, ownership/rollback/release-issue policy and verification commands.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m6-website-wiring-check.mjs',
    action: 'create',
    what: 'Guard the M6 export/script wiring including ./ws32 through the existing root tests/*-check.mjs npm test glob and prove no route/Worker/Wrangler/migration/dependency/release-matrix change.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws32-owner/*.test.mjs.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: WS32_RELEASE_MATRIX_PATH,
    action: 'none',
    what: 'WS32 must not change the release matrix; it only records and verifies its read-only SHA-256 digest.',
    before: null,
    after: null
  })
]);

export const WS32_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws32-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws32-owner/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws32-owner/*.test.mjs',
    'node packages/site-spec/src/ws32-owner/cli.js --help',
    'npm --prefix packages/site-spec test',
    'npm test',
    'npm run qa:distribution'
  ])
});
