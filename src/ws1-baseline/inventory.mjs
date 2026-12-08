// WS1 baseline: a machine-readable inventory of the ZIP launch and every optional
// service that already exists in this repository.
//
// This module is evidence, not a provisioning contract. It records what the code
// does at BASELINE_COMMIT so WS2 (provisioning contract) and WS3 (security/cost
// contract) can build parity without inventing a second path. Nothing here calls
// a provider, reads a secret, or changes a route.
//
// Vocabulary:
// - implementation: planned | in_pr | merged | deployed
// - availability:   release-matrix access stage (not_available | instructions_only |
//                   hosted_beta | external_beta | public)
// - verification:   not_tested | ci_only | owner_live | independent_live
// - capability:     one of pipeline/toolkit-capabilities.mjs TOOLKIT_CAPABILITY_STATES
//
// Click methodology (see METHODOLOGY): a "click" is one primary link/button
// activation. Checkbox toggles, typed values, provider dashboard work and provider
// consent screens are counted separately. Anchor jumps, <details> toggles and
// optional learn-more links are not counted.

export const BASELINE_VERSION = 1;
export const BASELINE_DATE = '2026-12-07';
export const BASELINE_COMMIT = '260fba5a040bd6b7e2c68e13c3e65cb2e553d71a';

export const METHODOLOGY = Object.freeze({
  subject: 'first-time owner, one site, one optional service, desktop browser',
  click:
    'One primary link or button activation. Excludes same-page anchor jumps, <details> toggles, ' +
    'learn-more links and checkbox/radio toggles.',
  providerApproval:
    'One distinct provider consent or install screen (GitHub OAuth, GitHub App installation, ' +
    'Cloudflare OAuth, Cloudflare incremental consent).',
  manualInput:
    'One typed value, file choice, account/repository selection, acknowledgement, or required ' +
    'external provider-dashboard action. Grouped fields on one screen count once.',
  system:
    'A background step with no owner action. Counted for traceability, not effort.',
  effort:
    'required clicks + required provider approvals + required manual inputs. Lower is better; ' +
    'this is the WS1 baseline that a unified WS2 journey must not exceed without an owner decision.',
  repeatUse:
    'A returning owner with an existing provider grant skips consent and account selection. ' +
    'Counts below are first-time, worst-case baseline.',
  excluded:
    'OAuth token lifetime, provider page rendering time, build/deploy time and retry count are ' +
    'not owner clicks and are recorded as system facts instead.',
  shared:
    'A step marked shared belongs to another journey (for example the launch approval that also ' +
    'includes analytics). It is listed for traceability but is not counted again.',
  ceiling:
    'A parity ceiling is the maximum required clicks, provider approvals and manual inputs a unified ' +
    'journey may use. Optional inspection clicks and optional inputs are excluded.'
});

export const STATUS_VOCABULARY = Object.freeze({
  implementation: Object.freeze(['planned', 'in_pr', 'merged', 'deployed']),
  availability: Object.freeze([
    'not_available',
    'instructions_only',
    'hosted_beta',
    'external_beta',
    'public'
  ]),
  verification: Object.freeze(['not_tested', 'ci_only', 'owner_live', 'independent_live']),
  capability: Object.freeze([
    'included_verified',
    'available_opt_in',
    'active_verified',
    'manual_setup',
    'blocked_permission_or_plan',
    'not_available'
  ])
});

const MODULES = Object.freeze({
  provisionSite: Object.freeze({
    path: 'pipeline/provision-site.mjs',
    exports: Object.freeze(['applyWebsite', 'previewWebsite']),
    test: 'pipeline/provision-site.test.mjs'
  }),
  provisionImportedSite: Object.freeze({
    path: 'pipeline/provision-imported-site.mjs',
    exports: Object.freeze(['pinImportedCommit']),
    test: 'onboarding/website-zip.test.mjs'
  }),
  verifySite: Object.freeze({
    path: 'pipeline/verify-site.mjs',
    exports: Object.freeze(['verifyWebsite', 'waitForWebsite', 'responseMatchesBytes']),
    test: 'pipeline/verify-site.test.mjs'
  }),
  launchSite: Object.freeze({
    path: 'pipeline/launch-site.mjs',
    exports: Object.freeze(['launchWebsite']),
    test: 'pipeline/launch-site.test.mjs'
  }),
  webAnalytics: Object.freeze({
    path: 'pipeline/web-analytics.mjs',
    exports: Object.freeze([
      'ensureWebAnalyticsSite',
      'analyticsBuildConfig',
      'projectBeaconToken',
      'withoutProjectBeacon'
    ]),
    test: 'pipeline/web-analytics.test.mjs'
  }),
  launchJobs: Object.freeze({
    path: 'onboarding/launch-jobs.mjs',
    exports: Object.freeze([
      'approvalSnapshot',
      'approveJob',
      'getOwnedJob',
      'listOwnedJobs',
      'findOwnedLiveToolkitJob',
      'hasCurrentOwnerSession'
    ]),
    test: 'onboarding/launch-jobs.test.mjs'
  }),
  websiteZip: Object.freeze({
    path: 'onboarding/website-zip.mjs',
    exports: Object.freeze(['extractWebsiteZip', 'isSitePath', 'MAX_ZIP_BYTES']),
    test: 'onboarding/website-zip.test.mjs'
  }),
  zipArtifacts: Object.freeze({
    path: 'onboarding/zip-artifacts.mjs',
    exports: Object.freeze([
      'isZipArtifact',
      'stageZip',
      'retainZip',
      'readZipManifest',
      'loadApprovedZip'
    ]),
    test: 'onboarding/website-zip.test.mjs'
  }),
  zipPreviewAccess: Object.freeze({
    path: 'onboarding/zip-preview-access.mjs',
    exports: Object.freeze(['zipPreviewConfigured', 'createZipPreview', 'verifyZipPreview']),
    test: 'onboarding/zip-preview-access.test.mjs'
  }),
  zipPreviewWorker: Object.freeze({
    path: 'onboarding/zip-preview-worker.mjs',
    exports: Object.freeze(['default']),
    test: 'onboarding/website-zip.test.mjs'
  }),
  importReport: Object.freeze({
    path: 'onboarding/import-report.mjs',
    exports: Object.freeze(['importReportMarkup']),
    test: 'onboarding/import-report.test.mjs'
  }),
  postLaunchOptions: Object.freeze({
    path: 'onboarding/post-launch-options.mjs',
    exports: Object.freeze(['createSiteOptionsRoutes', 'listOptionApprovals', 'optionsPathForJob']),
    test: 'onboarding/post-launch-options.test.mjs'
  }),
  ownerOptionActivation: Object.freeze({
    path: 'onboarding/owner-option-activation.mjs',
    exports: Object.freeze([
      'OWNER_FORMS_DEFAULTS',
      'ownerSelfActivationEnabled',
      'mintOwnerExecutionGrant',
      'storeOwnerFormsCostPrivacy'
    ]),
    test: 'onboarding/option-execution.test.mjs'
  }),
  optionExecutionStore: Object.freeze({
    path: 'onboarding/option-execution-store.mjs',
    exports: Object.freeze([
      'isOptionExecutionConfigured',
      'optionExecutionSchemaReady',
      'createD1OptionExecutionStore'
    ]),
    test: 'onboarding/option-execution.test.mjs'
  }),
  executeOption: Object.freeze({
    path: 'onboarding/execute-option.mjs',
    exports: Object.freeze(['executeOwnedStoredOption']),
    test: 'onboarding/option-execution.test.mjs'
  }),
  storedOptionApprovals: Object.freeze({
    path: 'onboarding/stored-option-approvals.mjs',
    exports: Object.freeze(['readOwnedStoredOptionApproval']),
    test: 'onboarding/stored-option-approvals.test.mjs'
  }),
  domainApprovalReview: Object.freeze({
    path: 'pipeline/domain-approval-review.mjs',
    exports: Object.freeze(['buildDomainApprovalReview']),
    test: 'pipeline/domain-approval-review.test.mjs'
  }),
  approvedExtensionConsumer: Object.freeze({
    path: 'pipeline/approved-extension-consumer.mjs',
    exports: Object.freeze(['buildEmailRoutingApprovalReview', 'consumeStoredToolkitApproval']),
    test: 'pipeline/approved-extension-consumer.test.mjs'
  }),
  cloudflareExtensionProvider: Object.freeze({
    path: 'pipeline/cloudflare-extension-provider.mjs',
    exports: Object.freeze(['createCloudflareExtensionProvider', 'ExtensionProviderError']),
    test: 'pipeline/cloudflare-extension-provider.test.mjs'
  }),
  formsProviderPlan: Object.freeze({
    path: 'pipeline/forms-provider-plan.mjs',
    exports: Object.freeze([
      'buildFormWorkerReview',
      'formsResourceNames',
      'isApprovedFormsMutation',
      'CUSTOMER_FORM_SCHEMA_SQL'
    ]),
    test: 'pipeline/forms-provider.test.mjs'
  }),
  formsCostPrivacy: Object.freeze({
    path: 'pipeline/forms-cost-privacy-approval.mjs',
    exports: Object.freeze([
      'buildFormsCostPrivacyReview',
      'verifyStoredFormsCostPrivacyApproval',
      'materializeApprovedFormsCostPrivacyRow'
    ]),
    test: 'pipeline/forms-cost-privacy-approval.test.mjs'
  }),
  customerFormWorker: Object.freeze({
    path: 'pipeline/customer-form-worker.mjs',
    exports: Object.freeze([
      'handleCustomerFormSubmission',
      'purgeExpiredCustomerFormSubmissions',
      'verifyCustomerFormAcceptance'
    ]),
    test: 'pipeline/customer-form-worker.test.mjs'
  }),
  customerFormWorkerSource: Object.freeze({
    path: 'pipeline/customer-form-worker-source.mjs',
    exports: Object.freeze(['CUSTOMER_FORM_WORKER_SOURCE', 'CUSTOMER_FORM_WORKER_MODULE']),
    test: 'pipeline/customer-form-worker.test.mjs'
  }),
  formDetection: Object.freeze({
    path: 'onboarding/form-detection.mjs',
    exports: Object.freeze(['detectContactForm', 'contactFormSummary']),
    test: 'onboarding/form-detection.test.mjs'
  }),
  formConnect: Object.freeze({
    path: 'onboarding/form-connect.mjs',
    exports: Object.freeze(['connectContactForm', 'formConnectSummary']),
    test: 'onboarding/form-connect.test.mjs'
  }),
  formMessages: Object.freeze({
    path: 'onboarding/form-messages.mjs',
    exports: Object.freeze(['readFormMessages', 'renderFormMessages', 'messagesProblem']),
    test: 'onboarding/form-messages.test.mjs'
  }),
  formsCostPrivacyStore: Object.freeze({
    path: 'onboarding/forms-cost-privacy-store.mjs',
    exports: Object.freeze(['createFormsCostPrivacyGate', 'formsCostPrivacySchemaReady']),
    test: 'onboarding/forms-cost-privacy-store.test.mjs'
  }),
  siteFilesProposal: Object.freeze({
    path: 'pipeline/site-files-proposal.mjs',
    exports: Object.freeze(['buildSiteFilesProposal']),
    test: 'pipeline/site-files-proposal.test.mjs'
  }),
  publishSiteFiles: Object.freeze({
    path: 'pipeline/publish-site-files.mjs',
    exports: Object.freeze(['readSiteFiles', 'publishSiteFiles', 'SiteFilesRefused']),
    test: 'pipeline/publish-site-files.test.mjs'
  }),
  siteFilesFlow: Object.freeze({
    path: 'onboarding/site-files-flow.mjs',
    exports: Object.freeze(['createSiteFilesRoutes', 'siteFilesEnabled']),
    test: 'pipeline/publish-site-files.test.mjs'
  }),
  redirectReviewProposal: Object.freeze({
    path: 'site/redirect-review-proposal.mjs',
    exports: Object.freeze(['buildStaticRedirectReviewProposal']),
    test: 'site/redirect-review-proposal.test.mjs'
  }),
  seoReviewProposal: Object.freeze({
    path: 'site/seo-review-proposal.mjs',
    exports: Object.freeze(['buildSeoReviewProposal']),
    test: 'site/seo-review-proposal.test.mjs'
  }),
  pagesAnalytics: Object.freeze({
    path: 'pipeline/pages-analytics.mjs',
    exports: Object.freeze(['readPagesAnalyticsStatus']),
    test: 'pipeline/pages-analytics.test.mjs'
  }),
  pagesAnalyticsPlan: Object.freeze({
    path: 'pipeline/pages-analytics-enablement-plan.mjs',
    exports: Object.freeze(['buildPagesAnalyticsEnablementPlan']),
    test: 'pipeline/pages-analytics-enablement-plan.test.mjs'
  }),
  toolkitAnalytics: Object.freeze({
    path: 'onboarding/toolkit-analytics.mjs',
    exports: Object.freeze(['loadToolkitAnalytics', 'renderToolkitAnalytics']),
    test: 'onboarding/toolkit-analytics.test.mjs'
  }),
  toolkitAnalyticsOptions: Object.freeze({
    path: 'onboarding/toolkit-analytics-options.mjs',
    exports: Object.freeze([
      'reviewAnalyticsOptions',
      'currentAnalyticsRequestFingerprint',
      'readOwnedAnalyticsConfiguration'
    ]),
    test: 'onboarding/toolkit-analytics.test.mjs'
  }),
  pagesPreviewPolicy: Object.freeze({
    path: 'pipeline/pages-preview-policy.mjs',
    exports: Object.freeze([
      'classifyPreviewPolicy',
      'planPreviewPolicy',
      'previewExposureNotice',
      'UPDATE_BRANCH_PATTERN'
    ]),
    test: 'pipeline/pages-preview-policy.test.mjs'
  }),
  pagesPrPreview: Object.freeze({
    path: 'pipeline/pages-pr-preview.mjs',
    exports: Object.freeze(['verifyExistingPrPreview']),
    test: 'pipeline/pages-pr-preview.test.mjs'
  }),
  toolkitPreview: Object.freeze({
    path: 'onboarding/toolkit-preview.mjs',
    exports: Object.freeze(['readToolkitPreviewStatus', 'renderToolkitPreviewStatus']),
    test: 'onboarding/toolkit-preview.test.mjs'
  }),
  assistantSetup: Object.freeze({
    path: 'onboarding/assistant-setup.mjs',
    exports: Object.freeze([
      'createAssistantSetupRoutes',
      'toolkitAssistantCta',
      'assistantScopes',
      'assistantScopesGranted'
    ]),
    test: 'onboarding/assistant-setup.test.mjs'
  }),
  assistantBootstrap: Object.freeze({
    path: 'onboarding/assistant-bootstrap.mjs',
    exports: Object.freeze([
      'assistantResourceNames',
      'consentMarkup',
      'accessGuideMarkup',
      'githubAppGuideMarkup',
      'installGuideMarkup',
      'createAssistantResources',
      'applyAccessVars',
      'applyGithubInstall',
      'putGithubAppPrivateKey',
      'upgradeAssistantApp',
      'rollbackCreated'
    ]),
    test: 'onboarding/assistant-setup.test.mjs'
  }),
  assistantBootstrapStore: Object.freeze({
    path: 'onboarding/assistant-bootstrap-store.mjs',
    exports: Object.freeze(['createAssistantBootstrapStore', 'assistantBootstrapEnabled']),
    test: 'onboarding/assistant-setup.test.mjs'
  }),
  assistantEditFlow: Object.freeze({
    path: 'assistant/edit-flow.mjs',
    exports: Object.freeze([]),
    test: 'assistant/edit-flow.test.mjs'
  }),
  optionalServiceBudget: Object.freeze({
    path: 'pipeline/optional-service-budget.mjs',
    exports: Object.freeze(['prepareOptionalExtensionReview', 'PUBLISHED_FREE_LIMITS']),
    test: 'pipeline/optional-service-budget.test.mjs'
  }),
  toolkitCapabilities: Object.freeze({
    path: 'pipeline/toolkit-capabilities.mjs',
    exports: Object.freeze(['summarizeOwnedToolkitSite', 'TOOLKIT_CAPABILITY_STATES']),
    test: 'pipeline/toolkit-capabilities.test.mjs'
  }),
  funnelAnalytics: Object.freeze({
    path: 'onboarding/funnel-analytics.mjs',
    exports: Object.freeze(['FUNNEL_STEPS', 'recordFunnel', 'countryFromRequest']),
    test: 'onboarding/funnel-analytics.test.mjs'
  })
});

const moduleRefs = (...names) => names.map(name => {
  const entry = MODULES[name];
  if (!entry) throw new Error('Unknown WS1 module reference: ' + name);
  return entry;
});

const step = (id, kind, required, label, evidence, extra = {}) =>
  Object.freeze({ id, kind, required, label, evidence: Object.freeze(evidence), ...extra });

const journey = (label, steps, notes) =>
  Object.freeze({ label, steps: Object.freeze(steps), notes: notes ? Object.freeze(notes) : undefined });

// ---------------------------------------------------------------------------
// ZIP launch
// ---------------------------------------------------------------------------

const zipLaunchSteps = [
  step('zip.connect-github', 'click', true, 'Connect GitHub',
    ['onboarding/landing.mjs', 'onboarding/provider-connection-help.mjs']),
  step('zip.github-oauth', 'provider-approval', true, 'GitHub OAuth consent',
    ['onboarding/worker.mjs'], { provider: 'github' }),
  step('zip.install-github-app', 'click', true, 'Install the Launch & Own GitHub App',
    ['onboarding/worker.mjs', 'pipeline/github-app-installation.mjs']),
  step('zip.github-app-install', 'provider-approval', true, 'GitHub App installation and repository access',
    ['onboarding/worker.mjs'], { provider: 'github' }),
  step('zip.refresh-after-install', 'manual-input', true,
    'Return to setup and reload the page after installing the app',
    ['onboarding/worker.mjs'], { dashboard: 'onboard' }),
  step('zip.select-repositories', 'manual-input', true,
    'Choose which repositories the app may access (only the needed repository)',
    ['onboarding/worker.mjs'], { dashboard: 'github' }),
  step('zip.connect-cloudflare', 'click', true, 'Connect Cloudflare',
    ['onboarding/landing.mjs', 'onboarding/provider-connection-help.mjs']),
  step('zip.cloudflare-oauth', 'provider-approval', true, 'Cloudflare OAuth consent',
    ['onboarding/worker.mjs'], { provider: 'cloudflare' }),
  step('zip.select-account', 'manual-input', true, 'Select the Cloudflare account that hosts the site',
    ['onboarding/worker.mjs'], { dashboard: 'onboard' }),
  step('zip.use-account', 'click', true, 'Use this account',
    ['onboarding/worker.mjs']),
  step('zip.enter-name', 'manual-input', true, 'Enter a business or website name',
    ['onboarding/worker.mjs'], { dashboard: 'onboard' }),
  step('zip.choose-file', 'manual-input', true, 'Choose the finished website ZIP (6 MiB limit)',
    ['onboarding/worker.mjs', 'onboarding/website-zip.mjs'], { dashboard: 'onboard' }),
  step('zip.upload-preview', 'click', true, 'Upload and preview',
    ['onboarding/worker.mjs']),
  step('zip.open-exact-preview', 'click', false, 'Open the exact preview (inspection, not approval)',
    ['onboarding/worker.mjs']),
  step('zip.open-private-preview', 'click', false, 'Open the private preview view',
    ['onboarding/worker.mjs', 'onboarding/zip-preview-access.mjs']),
  step('zip.trust-interactive-preview', 'manual-input', false,
    'Acknowledge that scripts and external assets can read preview files',
    ['onboarding/worker.mjs', 'onboarding/README.md'], { dashboard: 'onboard' }),
  step('zip.approve', 'click', true, 'Approve and create website',
    ['onboarding/worker.mjs']),
  step('zip.provision', 'system', false,
    'Create the private GitHub repository, commit the approved files atomically, create the Pages project and register Web Analytics',
    ['pipeline/provision-site.mjs', 'pipeline/provision-imported-site.mjs', 'onboarding/run-launch-jobs.mjs']),
  step('zip.continue-launch', 'click', false, 'Continue launch while a queued job has not advanced',
    ['onboarding/worker.mjs'], { conditional: true, note: 'Conditional control; scheduled runs can advance the job without it.' }),
  step('zip.check-live', 'click', false, 'Check if it is live while verification is due',
    ['onboarding/worker.mjs'], { conditional: true, note: 'Conditional control; the scheduled verifier can reach live without it.' }),
  step('zip.verify', 'system', false,
    'Verify the exact production commit and public homepage bytes',
    ['pipeline/verify-site.mjs', 'onboarding/run-launch-jobs.mjs']),
  step('zip.pages-access-token', 'manual-input', false,
    'Fallback: paste a Cloudflare Pages API token when OAuth Pages access is missing',
    ['onboarding/worker.mjs', 'onboarding/pages-access.mjs'], { dashboard: 'onboard' }),
  step('zip.pages-dashboard-project', 'manual-input', false,
    'Fallback: create the Pages project by hand in the Cloudflare dashboard',
    ['onboarding/worker.mjs', 'onboarding/README.md'], { dashboard: 'cloudflare' })
];

// Browser mock recording in tests/onboarding-mock.spec.mjs skips provider consent and
// app installation, and the mock server completes the launch without a polling click.
const zipMockSteps = [
  step('mock.connect-github', 'click', true, 'Connect GitHub', ['tests/onboarding-mock.spec.mjs']),
  step('mock.connect-cloudflare', 'click', true, 'Connect Cloudflare', ['tests/onboarding-mock.spec.mjs']),
  step('mock.select-account', 'manual-input', true, 'Select Demo Account', ['tests/onboarding-mock.spec.mjs']),
  step('mock.use-account', 'click', true, 'Use this account', ['tests/onboarding-mock.spec.mjs']),
  step('mock.fill-fields', 'manual-input', true, 'Fill the simple-site fields', ['tests/onboarding-mock.spec.mjs']),
  step('mock.preview', 'click', true, 'Preview my website', ['tests/onboarding-mock.spec.mjs']),
  step('mock.approve', 'click', true, 'Approve and create website', ['tests/onboarding-mock.spec.mjs'])
];

export const ZIP_LAUNCH = Object.freeze({
  id: 'zip_launch',
  label: 'ZIP upload to hosted launch',
  milestone: 'M0 baseline; hosted beta',
  summary:
    'One static ZIP becomes a private GitHub repository and a GitHub-connected Cloudflare Pages project. ' +
    'Approval binds the reviewed file paths and bytes; verification requires the exact production commit ' +
    'and public homepage bytes. Forms, custom domains and AI design are not part of this path.',
  status: Object.freeze({
    implementation: 'deployed',
    availability: 'hosted_beta',
    verification: 'owner_live',
    capability: 'included_verified',
    includedAtLaunch: true
  }),
  journeys: Object.freeze({
    primary: 'first_time_hosted',
    first_time_hosted: journey(
      'First-time owner, ZIP upload to live',
      zipLaunchSteps,
      [
        'Six required clicks reach approval; launch progression adds up to two more.',
        'Preview inspection is optional and does not approve anything.',
        'The Pages API token and dashboard project are fallbacks, not the expected path.'
      ]
    ),
    generated_site_mock: journey(
      'Generated-site Playwright mock (simulated providers; not ZIP evidence)',
      zipMockSteps,
      ['This recording uses withServer(false): it fills the generated-site form, not a ZIP upload, and skips provider consent.']
    )
  }),
  providerApprovals: Object.freeze([
    Object.freeze({ provider: 'github', screen: 'OAuth authorize', required: true }),
    Object.freeze({ provider: 'github', screen: 'App installation and repository access', required: true }),
    Object.freeze({ provider: 'cloudflare', screen: 'OAuth authorize', required: true })
  ]),
  providerMutations: Object.freeze({
    writesForFiveFileZip: 4,
    observedForFiveFileZip: Object.freeze([
      'POST /user/repos (create private repository)',
      'GraphQL createCommitOnBranch (one atomic commit for all uploaded files; expectedHeadOid guards the branch)',
      'POST /accounts/{account}/rum/site_info (Web Analytics site, when analytics is on)',
      'POST /accounts/{account}/pages/projects (create Pages project with build_config)'
    ]),
    note:
      'The approved hosted ZIP path passes approved.files, so pipeline/provision-site.mjs selects ' +
      'pinImportedCommit from pipeline/provision-imported-site.mjs: one createCommitOnBranch mutation ' +
      'bundles every file with expectedHeadOid. The per-file initializePages path belongs to the ' +
      'unapproved/operator path. The count is for a fresh five-file site with visitor insights on; ' +
      'reusing a repository or project, or opting out of analytics, reduces it.'
  }),
  scopes: Object.freeze({
    github: Object.freeze({
      userToServer: Object.freeze(['GET /user', 'POST /user/repos', 'repository contents read/write', 'branch read']),
      appPermissions: Object.freeze([
        'repository creation (repository_creation:write or administration:write)',
        'contents:write',
        'pull_requests:write (separately approved and verified)',
        'metadata:read'
      ])
    }),
    cloudflare: Object.freeze({
      base: Object.freeze([
        'account-settings.read',
        'account-settings.write',
        'page.read',
        'page.write',
        'offline_access'
      ]),
      note:
        'page.read/page.write are used for Pages; account-settings.write is used to register Web Analytics. ' +
        'The full configured base scope set is recorded in SCOPE_BASELINE.cloudflare.base.'
    })
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'approved_zip_unavailable', meaning: 'The approved ZIP artifact can no longer be read.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'artifact_storage_unavailable', meaning: 'R2 artifact storage failed; retryable.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'approval_snapshot_mismatch', meaning: 'The stored plan no longer matches the approved artifact.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'approved_deployment_pending', meaning: 'Pages has not yet served the approved commit; retryable.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'approved_html_not_served', meaning: 'Public bytes differ from the approved homepage.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'cloudflare_pages_dashboard_setup_required', meaning: 'The project must be created in the owner dashboard first.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'cloudflare_pages_access_changed', meaning: 'The saved Pages credential or account changed.', source: 'onboarding/run-launch-jobs.mjs' }),
    Object.freeze({ code: 'provider_unavailable / provider_request_rejected', meaning: 'Sanitized provider transport or rejection failure.', source: 'pipeline/provider-errors.mjs' }),
    Object.freeze({ code: 'retry_budget_exhausted', meaning: 'The bounded retry budget ended; owner continues from history.', source: 'onboarding/run-launch-jobs.mjs' })
  ]),
  modules: moduleRefs(
    'provisionSite', 'provisionImportedSite', 'verifySite', 'launchSite', 'launchJobs',
    'websiteZip', 'zipArtifacts', 'zipPreviewAccess', 'zipPreviewWorker', 'importReport',
    'webAnalytics', 'funnelAnalytics'
  ),
  gaps: Object.freeze([
    'The funnel has no app-installed, launch-live or failure events, so production end-to-end owner time cannot be measured from Analytics Engine today.',
    'The review page exposes conditional polling controls (Continue launch, Check if it is live); scheduled runs can complete both transitions without them.',
    'The mock trace proves action counts and background completion, not production provider latency or Pages deployment timing.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'Exact reviewed file paths and bytes bound to the approval digest.',
      'Provider consent and app installation remain explicit and separate from approval.',
      'No repository or Pages project before approval.',
      'Verification requires the canonical production commit and public homepage bytes.'
    ]),
    ceilings: Object.freeze({
      first_time_hosted: Object.freeze({
        clicks: 6, providerApprovals: 3, manualInputs: 5, effort: 14, conditionalClicks: 2
      })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze([
      'Required count excludes preview inspection and the two conditional launch-progression controls.',
      'The reproducible mocked trace records 5 owner clicks, 1 source-derived app-install click, 3 provider approvals, 5 manual inputs and background completion of both job transitions.'
    ])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'One resource manifest for repository, files, Pages project and optional analytics.',
      'A deterministic idempotency key per site and provider resource.',
      'A declared provider-call shape (one atomic file commit) visible before approval.',
      'Lifecycle states queued -> pending_deployment -> live/failed that the owner can observe without polling clicks.'
    ]),
    ws3: Object.freeze([
      'Least-privilege review of account-settings.write, page.write and repository creation.',
      'No durable central credential; current OAuth tokens are encrypted per session.',
      'Quota evidence for Workers CPU (the 5.19 MiB upload used 95 ms against a 10 ms Free invocation cap).'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/contracts/IMPORTED_SITE_CONTRACTS.md', claim: 'ZIP import limits and reused preview/artifact modules.' }),
    Object.freeze({ path: 'onboarding/README.md', claim: 'ZIP limits, preview modes, atomic file commit, approval and verification behavior.' }),
    Object.freeze({ path: 'distribution/release-matrix.json', claim: 'browser_zip is deployed, hosted_beta, owner_live.' }),
    Object.freeze({ path: 'docs/POST_LAUNCH_ANALYTICS.md', claim: 'Launch-time Web Analytics registration and unverified beacon injection.' }),
    Object.freeze({ path: 'tests/fixtures/ws1-baseline/zip-trace.mjs', claim: 'Reproducible mocked ZIP-on owner trace and background completion.' })
  ]),
  evidenceUrls: Object.freeze([
    'https://github.com/mitchelldawkinsjr/launch-and-own/issues/45#issuecomment-7087063896',
    'https://github.com/mitchelldawkinsjr/launch-and-own/issues/45#issuecomment-7087096052'
  ])
});

// ---------------------------------------------------------------------------
// Optional services
// ---------------------------------------------------------------------------

const forms = Object.freeze({
  id: 'forms',
  label: 'Contact forms (customer-owned Worker + D1)',
  milestone: 'post-launch optional service',
  summary:
    'A Turnstile widget, a dedicated customer D1 database, a retention cron and a form Worker are staged ' +
    'in the owner Cloudflare account after an incremental consent and a cost/privacy acknowledgement. ' +
    'The site form is connected by a reviewed pull request that the owner merges.',
  status: Object.freeze({
    implementation: 'merged',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'not_available',
    includedAtLaunch: false
  }),
  journeys: Object.freeze({
    primary: 'first_time_owner',
    first_time_owner: journey('First-time owner, form setup to connected form', [
      step('forms.open-options', 'click', true, 'Open Optional features from the site toolkit', ['onboarding/post-launch-options.mjs']),
      step('forms.cloudflare-consent', 'click', true, 'Allow form setup in Cloudflare', ['onboarding/worker.mjs']),
      step('forms.cloudflare-consent-screen', 'provider-approval', true, 'Cloudflare incremental consent (d1.write, workers-scripts.admin)', ['onboarding/worker.mjs'], { provider: 'cloudflare' }),
      step('forms.owner-email', 'manual-input', true, 'Enter the owner email for the form plan', ['onboarding/post-launch-options.mjs'], { dashboard: 'onboard' }),
      step('forms.review', 'click', true, 'Review contact form setup', ['onboarding/post-launch-options.mjs']),
      step('forms.turn-on', 'click', true, 'Turn on contact form', ['onboarding/worker.mjs']),
      step('forms.cost-privacy', 'manual-input', true, 'Confirm limits, cost and privacy acknowledgements', ['onboarding/worker.mjs'], { dashboard: 'onboard' }),
      step('forms.stage', 'system', false, 'Create Turnstile widget, customer D1, schema and deploy the form Worker', ['pipeline/approved-extension-consumer.mjs']),
      step('forms.connect', 'click', true, 'Connect your contact form', ['onboarding/post-launch-options.mjs']),
      step('forms.connect-approve', 'click', true, 'Approve the exact form change (opens a pull request)', ['onboarding/imported-edit-flow.mjs']),
      step('forms.merge', 'manual-input', true, 'Review and merge the pull request in GitHub', ['docs/CUSTOMER_FORM_WORKER.md'], { dashboard: 'github' })
    ], ['The operator grant is replaced by the owner cost/privacy row only when owner activation flags are enabled.']),
    request_only: journey('Stored request path (feature flags off)', [
      step('forms2.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('forms2.review', 'click', true, 'Review form request', ['onboarding/post-launch-options.mjs']),
      step('forms2.store', 'click', true, 'Store this request', ['onboarding/post-launch-options.mjs'])
    ])
  }),
  providerApprovals: Object.freeze([
    Object.freeze({ provider: 'cloudflare', screen: 'Incremental consent for d1.write and workers-scripts.admin', required: true })
  ]),
  scopes: Object.freeze({
    cloudflareIncremental: Object.freeze(['d1.write', 'workers-scripts.admin']),
    reusedBase: Object.freeze(['account-settings.write (Turnstile)']),
    note: 'Scopes are requested only for purpose=forms, never at ordinary sign-in.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'forms_provider_permissions_required', meaning: 'A required forms provider method or scope is missing.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'cost_privacy_gate_required / cost_privacy_gate_changed', meaning: 'The separate cost/privacy approval is missing or changed.', source: 'pipeline/forms-cost-privacy-approval.mjs' }),
    Object.freeze({ code: 'turnstile_widget_unverified / customer_d1_required', meaning: 'A staged provider resource was not returned as expected.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'forms_gate_changed_reconcile', meaning: 'A receipt belongs to an earlier gate; reconcile before retrying.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'forms_hostname_not_active', meaning: 'The Pages hostname is not the verified project hostname.', source: 'pipeline/approved-extension-consumer.mjs' })
  ]),
  modules: moduleRefs(
    'formsProviderPlan', 'formsCostPrivacy', 'customerFormWorker', 'customerFormWorkerSource',
    'formDetection', 'formConnect', 'formMessages', 'formsCostPrivacyStore',
    'approvedExtensionConsumer', 'optionExecutionStore', 'executeOption', 'ownerOptionActivation'
  ),
  gaps: Object.freeze([
    'No live acceptance on a real account; docs still say an operator grant is unchanged even though the owner-self path exists.',
    'Messages inbox reads the customer D1 with the owner grant, but deletion/export is only the retention cron.',
    'The site form connection is a second owner approval and a manual GitHub merge after the service setup.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'Separate incremental consent; no D1/Workers scopes at ordinary sign-in.',
      'Explicit cost, retention and privacy acknowledgement.',
      'Dedicated customer D1, never the onboarding database.',
      'No form goes live without an owner-merged site change.'
    ]),
    ceilings: Object.freeze({
      first_time_owner: Object.freeze({ clicks: 6, providerApprovals: 1, manualInputs: 3, effort: 10 })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze(['The service setup and the site form connection are currently two separate owner actions in one journey.'])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Model forms as a dependency chain: widget -> database -> schema -> Worker -> site connection.',
      'Receipt per provider step so a retry resumes without duplicate resources.',
      'Expose the exact site-form change as part of the same approved update.'
    ]),
    ws3: Object.freeze([
      'Keep D1/Workers grants incremental and revocable.',
      'Enforce retention, daily quota, body cap and fail-closed behavior.',
      'Record data ownership and deletion responsibility with the owner.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/CUSTOMER_FORM_WORKER.md', claim: 'Forms staging, Worker deploy, scopes and remaining gates.' }),
    Object.freeze({ path: 'docs/FORMS_COST_PRIVACY_APPROVAL.md', claim: 'Cost and privacy review contract.' }),
    Object.freeze({ path: 'docs/OPTIONAL_SERVICE_BUDGETS.md', claim: 'Workers/D1 free limits and paid caveats.' })
  ]),
  evidenceUrls: Object.freeze([
    'https://github.com/mitchelldawkinsjr/launch-and-own/issues/89#issuecomment-7111888230'
  ])
});

const domain = Object.freeze({
  id: 'domain',
  label: 'Custom domain attachment',
  milestone: 'post-launch optional service',
  summary:
    'Stores a reviewed hostname and, when operator/owner execution is enabled, attaches that exact hostname ' +
    'to the already-verified owner Pages project. It never writes MX, nameservers or arbitrary DNS.',
  status: Object.freeze({
    implementation: 'merged',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'manual_setup',
    includedAtLaunch: false
  }),
  journeys: Object.freeze({
    primary: 'first_time_owner',
    first_time_owner: journey('First-time owner, hostname review to Pages attachment', [
      step('domain.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('domain.hostname', 'manual-input', true, 'Enter the custom hostname', ['onboarding/post-launch-options.mjs'], { dashboard: 'onboard' }),
      step('domain.review', 'click', true, 'Review custom domain', ['onboarding/post-launch-options.mjs']),
      step('domain.attach', 'click', true, 'Turn on custom domain', ['onboarding/worker.mjs']),
      step('domain.provider-work', 'system', false, 'Attach the hostname to the verified Pages project', ['pipeline/approved-extension-consumer.mjs']),
      step('domain.dns', 'manual-input', true, 'Complete DNS/TLS in the owner zone or registrar', ['docs/DOMAIN_APPROVAL_REVIEW.md'], { dashboard: 'cloudflare' })
    ]),
    request_only: journey('Stored request path (feature flags off)', [
      step('domain2.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('domain2.review', 'click', true, 'Review domain request', ['onboarding/post-launch-options.mjs']),
      step('domain2.store', 'click', true, 'Store this request', ['onboarding/post-launch-options.mjs'])
    ])
  }),
  providerApprovals: Object.freeze([]),
  scopes: Object.freeze({
    reusedBase: Object.freeze(['page.read', 'page.write', 'zone.read', 'dns.read']),
    note: 'No new provider consent. Cloudflare Pages may create DNS records in a zone the owner controls.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'domain_owner_consent_required / verified_custom_hostname_required', meaning: 'Review input is missing or invalid.', source: 'pipeline/domain-approval-review.mjs' }),
    Object.freeze({ code: 'pages_domain_conflict / pages_attach_unverified', meaning: 'The hostname exists on another page or the attach response did not match.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'domain_permission_required', meaning: 'The provider lacks the attach method or permission.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'provider_resource_mismatch / provider_source_sha_changed', meaning: 'The site or source revision changed after review.', source: 'pipeline/approved-extension-consumer.mjs' })
  ]),
  modules: moduleRefs(
    'domainApprovalReview', 'approvedExtensionConsumer', 'optionExecutionStore',
    'executeOption', 'ownerOptionActivation', 'cloudflareExtensionProvider'
  ),
  gaps: Object.freeze([
    'Domain purchase and nameserver control remain outside the product.',
    'Cloudflare Pages can create DNS records automatically, so "no DNS write" is not a literal guarantee.',
    'Apex/www redirect mode is explicitly manual-review-required.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'Review the exact hostname against the verified owner project.',
      'No MX, nameserver or unrelated DNS writes.',
      'Owner completes DNS/TLS in their own account.'
    ]),
    ceilings: Object.freeze({
      first_time_owner: Object.freeze({ clicks: 3, providerApprovals: 0, manualInputs: 2, effort: 5 })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze(['The DNS/TLS step is provider work, not a Launch & Own click.'])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Declare domain attachment as a lifecycle with pending DNS and active states.',
      'Return the exact provider records the owner must create when automatic attachment is unavailable.'
    ]),
    ws3: Object.freeze([
      'Do not broaden Cloudflare scopes for DNS; use existing page/dns read plus the narrow attach call.',
      'Never promise the owner zone is untouched.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/DOMAIN_APPROVAL_REVIEW.md', claim: 'Review-only DNS/MX/nameserver contract.' }),
    Object.freeze({ path: 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md', claim: 'Execution gating and Pages auto-DNS caveat.' })
  ]),
  evidenceUrls: Object.freeze(['https://github.com/mitchelldawkinsjr/launch-and-own/issues/88'])
});

const redirects = Object.freeze({
  id: 'redirects',
  label: 'Same-host static redirects',
  milestone: 'post-launch optional service',
  summary:
    'Creates only a reviewed public/_redirects file from same-host path rules. It opens a pull request or ' +
    'merges after a preview-build policy check, then verifies the published file and HTTP behavior.',
  status: Object.freeze({
    implementation: 'merged',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'not_available',
    includedAtLaunch: false
  }),
  journeys: Object.freeze({
    primary: 'first_time_owner',
    first_time_owner: journey('First-time owner, two paths to published _redirects', [
      step('redirects.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('redirects.paths', 'manual-input', true, 'Enter the old and new same-host paths', ['onboarding/post-launch-options.mjs'], { dashboard: 'onboard' }),
      step('redirects.review', 'click', true, 'Review redirect', ['onboarding/site-files-flow.mjs']),
      step('redirects.publish', 'click', true, 'Approve and publish (or open a pull request)', ['onboarding/site-files-flow.mjs']),
      step('redirects.merge', 'manual-input', false, 'Merge the pull request if the PR route was chosen', ['docs/STATIC_REDIRECT_REVIEW_PROPOSAL.md'], { dashboard: 'github' })
    ], ['Apex/www redirects are manual-review-required and are not part of this journey.']),
    request_only: journey('Stored request then file review', [
      step('redirects2.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('redirects2.review-request', 'click', true, 'Review redirect request', ['onboarding/post-launch-options.mjs']),
      step('redirects2.store', 'click', true, 'Store this request', ['onboarding/post-launch-options.mjs']),
      step('redirects2.review-files', 'click', true, 'Review redirect', ['onboarding/site-files-flow.mjs']),
      step('redirects2.publish', 'click', true, 'Approve and publish', ['onboarding/site-files-flow.mjs'])
    ])
  }),
  providerApprovals: Object.freeze([]),
  scopes: Object.freeze({
    reusedBase: Object.freeze(['page.read (preview build policy)', 'GitHub contents:write and pull_requests:write']),
    note: 'No new provider consent; the file is published through the reviewed Git path.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'redirects_must_stay_on_the_same_host', meaning: 'External or malformed targets are rejected.', source: 'pipeline/domain-approval-review.mjs' }),
    Object.freeze({ code: 'unsafe_rule / no_rules', meaning: 'The path pair is missing or not a safe same-host rule.', source: 'onboarding/site-files-flow.mjs' }),
    Object.freeze({ code: 'file_exists', meaning: 'A _redirects file already exists; it is never replaced.', source: 'pipeline/site-files-proposal.mjs' }),
    Object.freeze({ code: 'www_redirect_unsupported', meaning: 'Apex/www requires separate DNS/TLS policy.', source: 'onboarding/site-files-flow.mjs' }),
    Object.freeze({ code: 'PreviewBuildPolicyUnavailable', meaning: 'Automatic preview builds are on or unverifiable.', source: 'onboarding/site-update-flow.mjs' })
  ]),
  modules: moduleRefs(
    'siteFilesProposal', 'publishSiteFiles', 'siteFilesFlow',
    'redirectReviewProposal', 'pagesPreviewPolicy'
  ),
  gaps: Object.freeze([
    'No live customer redirect has been published or HTTP-verified.',
    'Pages _redirects does not apply to Pages Functions or Worker-handled routes.',
    'The proposal is review-only; there is no live redirect rule created by the proposal module itself.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'Only same-host path rules; external targets rejected.',
      'Never replace an existing _redirects file.',
      'Preview builds must be off or verified before publishing.',
      'Owner sees exact file bytes before approval.'
    ]),
    ceilings: Object.freeze({
      first_time_owner: Object.freeze({ clicks: 3, providerApprovals: 0, manualInputs: 2, effort: 5 })
    }),
    allowedAlternates: Object.freeze([
      Object.freeze({
        journey: 'first_time_owner', kind: 'manual-input', count: 1,
        reason: 'Choosing the pull-request route requires the owner to merge it in GitHub.'
      })
    ]),
    notes: Object.freeze(['The PR branch is the only allowed additional owner action.'])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Treat _redirects as a file resource with content digest and base-commit binding.',
      'Reuse the same published-file lifecycle as SEO starter files.'
    ]),
    ws3: Object.freeze([
      'Keep preview policy verification before any push.',
      'Do not add Cloudflare Rules/Page Rules or bulk redirects without a separate review.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/STATIC_REDIRECT_REVIEW_PROPOSAL.md', claim: 'Review-only redirect contract and exclusions.' }),
    Object.freeze({ path: 'onboarding/site-files-flow.mjs', claim: 'Current owner review and publish path.' })
  ]),
  evidenceUrls: Object.freeze(['https://github.com/mitchelldawkinsjr/launch-and-own/issues/88'])
});

const emailRouting = Object.freeze({
  id: 'email_routing',
  label: 'Email forwarding (Email Routing rule)',
  milestone: 'post-launch optional service',
  summary:
    'Creates only the exact contact@hostname forwarding rule to an owner-verified external mailbox after a ' +
    'matching applied domain, active Pages hostname, ready zone MX and Email Routing settings. It never ' +
    'writes MX, never provides a sending mailbox and never verifies mailboxes on the owner behalf.',
  status: Object.freeze({
    implementation: 'merged',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'not_available',
    includedAtLaunch: false
  }),
  journeys: Object.freeze({
    primary: 'first_time_owner',
    first_time_owner: journey('First-time owner, mailbox review to routing rule', [
      step('email.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('email.mailbox', 'manual-input', true, 'Enter the external forwarding mailbox', ['onboarding/post-launch-options.mjs'], { dashboard: 'onboard' }),
      step('email.review', 'click', true, 'Review email forwarding', ['onboarding/post-launch-options.mjs']),
      step('email.turn-on', 'click', true, 'Turn on email forwarding', ['onboarding/worker.mjs']),
      step('email.provider-work', 'system', false, 'Create the exact contact@hostname forwarding rule', ['pipeline/approved-extension-consumer.mjs']),
      step('email.prereqs', 'manual-input', true, 'Enable Email Routing, MX and destination verification in Cloudflare', ['docs/DOMAIN_APPROVAL_REVIEW.md'], { dashboard: 'cloudflare' })
    ], ['Requires an applied custom domain first; the domain journey is a prerequisite, not a click here.']),
    request_only: journey('Stored request path (feature flags off)', [
      step('email2.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('email2.review', 'click', true, 'Review email request', ['onboarding/post-launch-options.mjs']),
      step('email2.store', 'click', true, 'Store this request', ['onboarding/post-launch-options.mjs'])
    ])
  }),
  providerApprovals: Object.freeze([]),
  scopes: Object.freeze({
    reusedBase: Object.freeze([
      'zone.read',
      'email-routing-address.read',
      'email-routing-rule.read',
      'email-routing-rule.write',
      'email-routing-account-rule.read',
      'dns.read'
    ]),
    note: 'These email/DNS read scopes are already in the ordinary sign-in grant, before any email request.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'applied_domain_row_required / matching_applied_domain_required', meaning: 'No exact applied domain for this site.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'domain_not_active_on_owned_pages', meaning: 'The hostname is not active on the verified Pages project.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'email_routing_dns_not_ready / email_hostname_mx_not_ready', meaning: 'The exact host MX set is not ready.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'verified_existing_destination_required', meaning: 'The destination mailbox is missing or unverified.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'existing_email_rule_conflict / email_rule_unverified', meaning: 'An existing rule conflicts or the created rule did not verify.', source: 'pipeline/approved-extension-consumer.mjs' })
  ]),
  modules: moduleRefs(
    'approvedExtensionConsumer', 'cloudflareExtensionProvider', 'optionExecutionStore',
    'executeOption', 'ownerOptionActivation', 'domainApprovalReview'
  ),
  gaps: Object.freeze([
    'No live acceptance on a real zone; requires a verified external destination mailbox.',
    'Mailbox verification and MX enablement are manual provider steps.',
    'Only the fixed contact@hostname alias is supported.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'Never write MX or nameservers.',
      'Require an applied active domain on the same project.',
      'Require a verified external destination mailbox.',
      'Create only the exact fixed forwarding rule.'
    ]),
    ceilings: Object.freeze({
      first_time_owner: Object.freeze({ clicks: 3, providerApprovals: 0, manualInputs: 2, effort: 5 })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze(['Domain setup is an additional journey; this ceiling is email rule setup only.'])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Declare domain as a hard dependency of email with its own lifecycle.',
      'Receipt the created rule and expose conflict/reconciliation states.'
    ]),
    ws3: Object.freeze([
      'Move email-routing-rule.write out of ordinary sign-in if possible; request it incrementally.',
      'Never send mail or create a sending mailbox.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/DOMAIN_APPROVAL_REVIEW.md', claim: 'Email Routing review states and no-MX guarantee.' }),
    Object.freeze({ path: 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md', claim: 'Applied-domain and provider-readiness prerequisites.' })
  ]),
  evidenceUrls: Object.freeze(['https://github.com/mitchelldawkinsjr/launch-and-own/issues/88'])
});

const analytics = Object.freeze({
  id: 'analytics',
  label: 'Visitor insights (Cloudflare Web Analytics)',
  milestone: 'launch default + post-launch optional review',
  summary:
    'New launches store analytics:true in the approved plan; launch registers a Web Analytics site and sets ' +
    'the Pages build_config so the beacon is added on deploy. A read-only status adapter and a review-only ' +
    'enablement plan exist for the toolkit. Beacon injection on the first real deploy is not yet verified.',
  status: Object.freeze({
    implementation: 'deployed',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'manual_setup',
    includedAtLaunch: true
  }),
  journeys: Object.freeze({
    primary: 'included_at_launch',
    included_at_launch: journey('Included at launch (no optional-service click)', [
      step('analytics.bundled-consent', 'provider-approval', true,
        'Cloudflare sign-in consent already includes account-settings.write', ['onboarding/worker.mjs'],
        { provider: 'cloudflare', shared: true }),
      step('analytics.approve-plan', 'click', true, 'Approve the launch plan that already includes visitor insights', ['onboarding/worker.mjs'], { shared: true }),
      step('analytics.opt-out', 'click', false, 'Turn off visitor insights before approval', ['onboarding/worker.mjs']),
      step('analytics.register', 'system', false, 'Register the Web Analytics site and set Pages build_config at launch', ['pipeline/provision-site.mjs', 'pipeline/web-analytics.mjs'])
    ], ['The approval click belongs to the ZIP launch; it is not an extra analytics journey.']),
    optional_review: journey('Optional review/enablement from the toolkit', [
      step('analytics.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('analytics.review', 'click', true, 'Review visitor insights', ['onboarding/post-launch-options.mjs']),
      step('analytics.consent', 'manual-input', true, 'Acknowledge the privacy and beacon impact', ['onboarding/post-launch-options.mjs'], { dashboard: 'onboard' }),
      step('analytics.turn-on', 'click', true, 'Turn on visitor insights', ['onboarding/post-launch-options.mjs'])
    ])
  }),
  providerApprovals: Object.freeze([
    Object.freeze({
      provider: 'cloudflare',
      screen: 'account-settings.write included in the ordinary OAuth consent',
      required: true,
      note: 'Bundled with sign-in, not a separate analytics consent.'
    })
  ]),
  scopes: Object.freeze({
    reusedBase: Object.freeze(['account-settings.write', 'page.read', 'page.write']),
    note: 'A grant without account-settings.write launches the site without analytics.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'analytics_provider_permissions_required', meaning: 'The analytics provider methods or scopes are missing.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'analytics_site_mismatch', meaning: 'The stored analysis does not match the current Pages project.', source: 'pipeline/approved-extension-consumer.mjs' }),
    Object.freeze({ code: 'blocked_permission_or_plan', meaning: 'Session fence, token or Pages permission failed.', source: 'pipeline/pages-analytics.mjs' }),
    Object.freeze({ code: 'tag_reported_activation_unverified', meaning: 'A tag exists but beacon injection and traffic are unverified.', source: 'docs/POST_LAUNCH_ANALYTICS.md' })
  ]),
  modules: moduleRefs(
    'webAnalytics', 'pagesAnalytics', 'pagesAnalyticsPlan',
    'toolkitAnalytics', 'toolkitAnalyticsOptions', 'optionalServiceBudget'
  ),
  gaps: Object.freeze([
    'Whether build_config at project creation injects the beacon on the first deploy is unverified against real Pages.',
    'The adapter returns metrics.status=not_queried and never active_verified.',
    'account-settings.write is requested at ordinary sign-in for every owner, not only analytics users.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'Analytics is included in the approved plan and can be turned off before approval.',
      'Only the project own beacon is accepted; no third-party tracker.',
      'No metrics claim without measured data.'
    ]),
    ceilings: Object.freeze({
      included_at_launch: Object.freeze({ clicks: 0, providerApprovals: 0, manualInputs: 0, effort: 0 }),
      optional_review: Object.freeze({ clicks: 3, providerApprovals: 0, manualInputs: 1, effort: 4 })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze([
      'The bundled path adds no optional-service owner action.',
      'The optional toolkit path is a separate measured parity surface: 3 clicks and 1 privacy/beacon acknowledgement.'
    ])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Make analytics an explicit optional resource with an idempotent site registration receipt.',
      'Expose whether the beacon is configured, injected and verified as separate states.'
    ]),
    ws3: Object.freeze([
      'Justify account-settings.write at sign-in or move it to incremental consent.',
      'Document privacy, retention and no-cookie behavior.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/POST_LAUNCH_ANALYTICS.md', claim: 'Default-on launch analytics, adapter states and unverified beacon.' }),
    Object.freeze({ path: 'pipeline/provision-site.mjs', claim: 'RUM site creation and build_config at project creation.' }),
    Object.freeze({ path: 'onboarding/toolkit-analytics.mjs', claim: 'Read-only toolkit panel.' })
  ]),
  evidenceUrls: Object.freeze(['https://github.com/mitchelldawkinsjr/launch-and-own/issues/85'])
});

const previews = Object.freeze({
  id: 'previews',
  label: 'Private update previews (PR previews)',
  milestone: 'post-launch optional service',
  summary:
    'A read-only policy/status path reports the Pages preview build setting. The stored request is review-only: ' +
    'no preview URL is returned, no preview build is enabled and Cloudflare Access protection is not verified. ' +
    'The ZIP launch itself has a separate private preview inside the onboarding flow.',
  status: Object.freeze({
    implementation: 'merged',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'blocked_permission_or_plan',
    includedAtLaunch: false
  }),
  journeys: Object.freeze({
    primary: 'first_time_owner',
    first_time_owner: journey('First-time owner, preview request only', [
      step('previews.open-options', 'click', true, 'Open Optional features', ['onboarding/post-launch-options.mjs']),
      step('previews.acknowledge', 'manual-input', true, 'Acknowledge that draft preview links can be public', ['onboarding/post-launch-options.mjs'], { dashboard: 'onboard' }),
      step('previews.request', 'click', true, 'Request private update previews (stores the request immediately)', ['onboarding/post-launch-options.mjs'])
    ], ['There is deliberately no activation click: the current implementation is read-only.']),
    zip_private_preview: journey('ZIP private preview inside the launch journey', [
      step('previews.open-exact', 'click', false, 'Open the exact preview from the review page', ['onboarding/worker.mjs']),
      step('previews.open-bundled', 'click', false, 'Open the script-free private preview', ['onboarding/worker.mjs', 'onboarding/zip-preview-access.mjs']),
      step('previews.open-interactive', 'click', false, 'Open the interactive preview and trust scripts', ['onboarding/worker.mjs', 'onboarding/zip-preview-access.mjs'])
    ])
  }),
  activationDependencies: Object.freeze([
    'Separate operator Cloudflare Access policy review before any preview build is enabled.',
    'A stored owner consent that can be withdrawn.'
  ]),
  providerApprovals: Object.freeze([]),
  scopes: Object.freeze({
    reusedBase: Object.freeze(['page.read (preview setting)', 'GitHub contents:read and pull_requests:read']),
    note: 'No Access scope is available in the current OAuth grant; Access verification is manual.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'authorization_changed_or_expired', meaning: 'The owner session or consent changed during verification.', source: 'pipeline/pages-pr-preview.mjs' }),
    Object.freeze({ code: 'preview access not verified', meaning: 'No Access policy proof; no preview URL is returned.', source: 'pipeline/pages-pr-preview.mjs' }),
    Object.freeze({ code: 'preview-metadata-verified-protection-pending', meaning: 'Positive metadata state only, not protection or content.', source: 'pipeline/pages-pr-preview.mjs' })
  ]),
  modules: moduleRefs(
    'pagesPreviewPolicy', 'pagesPrPreview', 'toolkitPreview', 'zipPreviewAccess'
  ),
  gaps: Object.freeze([
    'Preview builds are public by default; all-branch previews are unsafe.',
    'No customer UI activation, stored consent or Access verification is implemented.',
    'Disabling new preview builds does not remove already-published preview URLs.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'No preview URL until Access and exact revision are verified.',
      'Never enable all-branch previews.',
      'Preview existence is not publication proof.'
    ]),
    ceilings: Object.freeze({
      first_time_owner: Object.freeze({ clicks: 2, providerApprovals: 0, manualInputs: 1, effort: 3 })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze(['The 2 clicks and 1 acknowledgement only store a request; they do not enable previews. Access review is a separate activation dependency, not owner effort.'])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Declare preview enablement as a separate lifecycle with consent and Access prerequisites.',
      'Return a deployment/revision-bound preview reference, never a raw URL.'
    ]),
    ws3: Object.freeze([
      'Add Access policy verification or keep previews disabled.',
      'Review Pages build quotas and retained deployment exposure.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'docs/PAGES_PR_PREVIEWS.md', claim: 'Preview states and toolkit status.' }),
    Object.freeze({ path: 'docs/PAGES_PR_PREVIEW_SAFETY.md', claim: 'Read-only verifier contract and Access gap.' }),
    Object.freeze({ path: 'docs/TOOLKIT_PREVIEW_ACCEPTANCE.md', claim: 'Acceptance and rollback requirements.' })
  ]),
  evidenceUrls: Object.freeze(['https://github.com/mitchelldawkinsjr/launch-and-own/issues/86#issuecomment-7089724208'])
});

const assistant = Object.freeze({
  id: 'assistant',
  label: 'Customer-owned website assistant (hosted bootstrap)',
  milestone: 'M1.5 design + M2 proof of concept',
  summary:
    'A hosted bootstrap creates a private assistant repo, D1 and bootstrap Worker in the owner accounts after ' +
    'consent, then requires manual Cloudflare Access and GitHub App setup. The assistant reuses the shared ' +
    'imported edit, preview and PR modules rather than forking a publishing stack.',
  status: Object.freeze({
    implementation: 'merged',
    availability: 'not_available',
    verification: 'ci_only',
    capability: 'not_available',
    includedAtLaunch: false
  }),
  journeys: Object.freeze({
    primary: 'first_time_owner_hosted_bootstrap',
    first_time_owner_hosted_bootstrap: journey('First-time owner, hosted bootstrap to assistant URL', [
      step('assistant.open', 'click', true, 'Open Set up private assistant from the site toolkit', ['onboarding/worker.mjs', 'onboarding/assistant-setup.mjs']),
      step('assistant.consent', 'click', true, 'Continue after the two consent acknowledgements', ['onboarding/assistant-setup.mjs']),
      step('assistant.consent-boxes', 'manual-input', true, 'Accept resource creation/cost and owner-merge responsibilities', ['onboarding/assistant-setup.mjs'], { dashboard: 'onboard' }),
      step('assistant.allow', 'click', true, 'Allow assistant setup in Cloudflare', ['onboarding/assistant-setup.mjs']),
      step('assistant.cloudflare-consent', 'provider-approval', true, 'Cloudflare incremental consent (d1.write, workers-scripts.admin, ai.write)', ['onboarding/worker.mjs'], { provider: 'cloudflare' }),
      step('assistant.create', 'click', true, 'Create resources', ['onboarding/assistant-setup.mjs']),
      step('assistant.create-provider', 'system', false, 'Create the private repo, D1 database and bootstrap Worker', ['onboarding/assistant-bootstrap.mjs']),
      step('assistant.access-guide', 'manual-input', true, 'Create the Cloudflare Access application and copy team domain, AUD and owner sub', ['onboarding/assistant-bootstrap.mjs'], { dashboard: 'cloudflare' }),
      step('assistant.access-save', 'click', true, 'Save Access settings', ['onboarding/assistant-setup.mjs']),
      step('assistant.github-app-create', 'manual-input', true, 'Create a private GitHub App and generate a private key', ['onboarding/assistant-bootstrap.mjs'], { dashboard: 'github' }),
      step('assistant.github-app-save', 'click', true, 'Save App credentials', ['onboarding/assistant-setup.mjs']),
      step('assistant.github-app-install', 'provider-approval', true, 'Install the GitHub App on only the website repository', ['onboarding/assistant-bootstrap.mjs'], { provider: 'github' }),
      step('assistant.install-ids', 'manual-input', true, 'Copy the installation id and confirm the website repository id into the install form', ['onboarding/assistant-setup.mjs'], { dashboard: 'github' }),
      step('assistant.install-save', 'click', true, 'Finish setup', ['onboarding/assistant-setup.mjs']),
      step('assistant.deploy', 'click', true, 'Deploy assistant UI', ['onboarding/assistant-setup.mjs']),
      step('assistant.open-url', 'click', true, 'Open your assistant', ['onboarding/assistant-setup.mjs'])
    ], ['The CLI reference path replaces the hosted clicks with a terminal script and wrangler login.']),
    customer_run_cli: journey('Customer-run CLI reference path', [
      step('assistant-cli.consent', 'manual-input', true, 'Type YES on the consent/cost screen', ['assistant/README.md'], { dashboard: 'terminal' }),
      step('assistant-cli.wrangler', 'provider-approval', true, 'wrangler login Cloudflare consent', ['assistant/README.md'], { provider: 'cloudflare' }),
      step('assistant-cli.access', 'manual-input', true, 'Create Access app and paste team domain/AUD/sub', ['assistant/README.md'], { dashboard: 'cloudflare' }),
      step('assistant-cli.github-app', 'manual-input', true, 'Create the GitHub App and install it on only the website repo', ['assistant/README.md'], { dashboard: 'github' })
    ])
  }),
  providerApprovals: Object.freeze([
    Object.freeze({ provider: 'cloudflare', screen: 'Incremental consent for d1.write, workers-scripts.admin and ai.write', required: true }),
    Object.freeze({ provider: 'github', screen: 'Install the customer private GitHub App on one repository', required: true })
  ]),
  scopes: Object.freeze({
    cloudflareIncremental: Object.freeze(['d1.write', 'workers-scripts.admin', 'ai.write']),
    githubApp: Object.freeze([
      'contents:write',
      'pull_requests:write',
      'metadata:read'
    ]),
    note: 'Launch & Own requests only the Cloudflare incremental scopes; the customer GitHub App is created by the customer with contents/pull-requests/metadata only and no repository-creation or settings permission.'
  }),
  errors: Object.freeze([
    Object.freeze({ code: 'assistant_bootstrap_create_failed', meaning: 'Private repo, D1 or Worker creation failed; retry from state.', source: 'onboarding/assistant-setup.mjs' }),
    Object.freeze({ code: 'assistant_bootstrap_access_failed', meaning: 'Access values did not verify; the assistant URL stays 503.', source: 'onboarding/assistant-setup.mjs' }),
    Object.freeze({ code: 'assistant_bootstrap_github_app_failed', meaning: 'The App id or private key was rejected.', source: 'onboarding/assistant-setup.mjs' }),
    Object.freeze({ code: 'assistant_bootstrap_install_failed', meaning: 'Installation or repository id was rejected.', source: 'onboarding/assistant-setup.mjs' }),
    Object.freeze({ code: 'assistant_bootstrap_upgrade_failed', meaning: 'The assistant app upgrade/deploy failed.', source: 'onboarding/assistant-setup.mjs' })
  ]),
  modules: moduleRefs(
    'assistantSetup', 'assistantBootstrap', 'assistantBootstrapStore',
    'assistantEditFlow', 'provisionSite', 'verifySite', 'optionalServiceBudget'
  ),
  gaps: Object.freeze([
    'Hosted bootstrap is not a one-click install: Access and a private GitHub App are manual dashboard work with copied identifiers.',
    'The release matrix says not_available, assistant/README says planned/not released, and the committed Worker config sets the bootstrap flag true. Deployed vars must be checked before any claim.',
    'No independent owner acceptance or public GA.'
  ]),
  parity: Object.freeze({
    mustPreserve: Object.freeze([
      'The assistant reuses the shared edit, preview and PR modules; no second publishing stack.',
      'The model never provisions provider resources or approves for the owner.',
      'Launch & Own holds no durable credential for the customer assistant.',
      'Access and the GitHub App remain customer-owned.'
    ]),
    ceilings: Object.freeze({
      first_time_owner_hosted_bootstrap: Object.freeze({ clicks: 9, providerApprovals: 2, manualInputs: 4, effort: 15 })
    }),
    allowedAlternates: Object.freeze([]),
    notes: Object.freeze([
      'Manual inputs are the consent acknowledgement, Access guide, GitHub App guide and install ids; each provider dashboard flow is one grouped input.',
      'Hosted bootstrap is far heavier than the service it installs; parity should reduce manual identifier copying.'
    ])
  }),
  contractNeeds: Object.freeze({
    ws2: Object.freeze([
      'Model the assistant as a separate customer-run deployment with its own resource manifest.',
      'Reuse the shared edit/preview/PR interfaces rather than defining a fork.',
      'Expose resume, rollback and uninstall states.'
    ]),
    ws3: Object.freeze([
      'Never hold durable customer credentials; installation tokens stay in the customer Worker.',
      'Keep Cloudflare scopes incremental and purpose-specific.',
      'Define Access, tenant fencing and revocation evidence before availability changes.'
    ])
  }),
  evidence: Object.freeze([
    Object.freeze({ path: 'assistant/README.md', claim: 'Hosted bootstrap and CLI setup paths, manual steps and limits.' }),
    Object.freeze({ path: 'docs/design/personal-assistant/README.md', claim: 'Design-only status, accepted ADRs and contract dependencies.' }),
    Object.freeze({ path: 'docs/design/personal-assistant/provisioning-plan.md', claim: 'Resource manifest, consent and rollback plan.' }),
    Object.freeze({ path: 'docs/design/personal-assistant/threat-model.md', claim: 'Security and credential boundaries.' })
  ]),
  evidenceUrls: Object.freeze([
    'https://github.com/mitchelldawkinsjr/launch-and-own/issues/165',
    'https://github.com/mitchelldawkinsjr/launch-and-own/pull/170'
  ])
});

export const SERVICES = Object.freeze([
  ZIP_LAUNCH, forms, domain, redirects, emailRouting, analytics, previews, assistant
]);

// ---------------------------------------------------------------------------
// Cross-cutting facts
// ---------------------------------------------------------------------------

export const SCOPE_BASELINE = Object.freeze({
  github: Object.freeze({
    appSlug: 'launch-and-own',
    userOAuthOperations: Object.freeze([
      'GET /user',
      'POST /user/repos',
      'GET/PUT repository contents',
      'GET branch head',
      'POST pull requests (separate approval)'
    ]),
    appPermissions: Object.freeze([
      'repository_creation:write (or administration:write)',
      'contents:write',
      'pull_requests:write',
      'metadata:read'
    ]),
    installScope: 'Selected repositories only; the owner chooses access on the GitHub install screen.'
  }),
  cloudflare: Object.freeze({
    base: Object.freeze([
      'account-settings.read',
      'account-settings.write',
      'page.read',
      'page.write',
      'zone.read',
      'zone-settings.read',
      'dns.read',
      'email-routing-address.read',
      'email-routing-rule.read',
      'email-routing-rule.write',
      'email-routing-account-rule.read',
      'offline_access'
    ]),
    incrementalForms: Object.freeze(['d1.write', 'workers-scripts.admin']),
    incrementalAssistant: Object.freeze(['d1.write', 'workers-scripts.admin', 'ai.write']),
    notes: Object.freeze([
      'Base scopes are requested for every owner at ordinary sign-in, including email-routing-rule.write and account-settings.write.',
      'Forms and assistant scopes are requested only through purpose=forms or purpose=assistant.',
      'A malformed incremental scope id is dropped rather than sent.'
    ])
  }),
  durableCentralCredentials: false,
  tokenStorage:
    'OAuth access/refresh tokens are encrypted per owner session in onboarding D1; the assistant private key stays in the customer Worker.'
});

export const CONFIG_OBSERVATIONS = Object.freeze([
  Object.freeze({
    key: 'OPTION_ASSISTANT_BOOTSTRAP_ENABLED',
    observed: 'true',
    documentedExpectation: 'Default false; flag stays off until Domain confirms purpose=assistant scopes',
    sources: Object.freeze([
      'assistant/README.md',
      'onboarding/README.md',
      'docs/design/personal-assistant/adr-001-cloudflare-scopes.md',
      'distribution/release-matrix.json'
    ]),
    risk: 'A deploy from this config enables a not_available surface. Verify the deployed var, not the repo file.'
  }),
  Object.freeze({
    key: 'OPTION_EXECUTION_ENABLED',
    observed: 'true',
    documentedExpectation: 'Execution flags are intentionally absent from the checked-in Wrangler configuration; do not enable by default',
    sources: Object.freeze(['docs/APPROVED_EXTENSION_CONSUMER.md']),
    risk: 'A deploy from this config turns on the operator-approved extension execution endpoint that the consumer contract says must stay off.'
  }),
  Object.freeze({
    key: 'OPTION_OWNER_ACTIVATION_ENABLED',
    observed: 'true',
    documentedExpectation: 'Optional features remain gated until live acceptance',
    sources: Object.freeze(['docs/POST_LAUNCH_OPTIONS_APPROVALS.md', 'docs/TOOLKIT_DASHBOARD_GAPS.md']),
    risk: 'Owner self-activation is enabled in config while the release matrix keeps forms/domains/email not_available.'
  }),
  Object.freeze({
    key: 'OPTION_FORMS_ENABLED',
    observed: 'true',
    documentedExpectation: 'Forms execution remains gated; no live acceptance',
    sources: Object.freeze(['docs/CUSTOMER_FORM_WORKER.md', 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md']),
    risk: 'Enables forms scopes and the forms turn-on path if deployed.'
  }),
  Object.freeze({
    key: 'OPTION_EMAIL_ENABLED',
    observed: 'true',
    documentedExpectation: 'Email execution remains gated',
    sources: Object.freeze(['docs/POST_LAUNCH_OPTIONS_APPROVALS.md']),
    risk: 'Enables email rule execution if a matching applied domain exists.'
  }),
  Object.freeze({
    key: 'OPTION_DOMAIN_ENABLED',
    observed: 'true',
    documentedExpectation: 'Custom domains are not available end to end',
    sources: Object.freeze(['README.md', 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md']),
    risk: 'Enables Pages hostname attachment if deployed.'
  }),
  Object.freeze({
    key: 'OPTION_ANALYTICS_ENABLED',
    observed: 'true',
    documentedExpectation: 'Optional analytics enablement awaits independent acceptance',
    sources: Object.freeze(['docs/POST_LAUNCH_ANALYTICS.md']),
    risk: 'Exposes the optional analytics review path in addition to launch-default analytics.'
  }),
  Object.freeze({
    key: 'OPTION_SITE_FILES_ENABLED',
    observed: 'true',
    documentedExpectation: 'SEO starter and same-site redirects open exact file review',
    sources: Object.freeze(['docs/POST_LAUNCH_OPTIONS_APPROVALS.md']),
    risk: 'Enables the file publish path; no live redirect acceptance yet.'
  }),
  // Post-baseline gates: absent at measured WS1 revision 260fba5a (2026-12-07).
  // Committed false by M3 #257 (68a8a0b), enabled true by #260 (75c7a19); both
  // read true in onboarding/wrangler.jsonc on current main.
  Object.freeze({
    key: 'OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED',
    observed: 'true',
    documentedExpectation: 'Default off; guided handoff requires the reviewed bundle, exact receipts and verified repository identity',
    sources: Object.freeze(['docs/design/personal-assistant/m3-hosted-handoff.md']),
    risk: 'A deploy from this config enables the assistant manifest handoff pilot surface. Verify the deployed var, not the repo file.'
  }),
  Object.freeze({
    key: 'OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED',
    observed: 'true',
    documentedExpectation: 'Default off; enable only after Domain confirms account-scoped read grant eligibility',
    sources: Object.freeze(['docs/design/personal-assistant/m3-hosted-handoff.md']),
    risk: 'A deploy from this config lets assistant setup request access-org.read and access.read discovery scopes.'
  }),
  Object.freeze({
    key: 'OPTION_ASSISTANT_ACCESS_AUTOMATION_ENABLED',
    observed: 'true',
    documentedExpectation: 'Access automation runs only with the registered Access write and identity scopes',
    sources: Object.freeze(['onboarding/assistant-release-config.test.mjs', 'onboarding/wrangler.jsonc']),
    risk: 'A deploy from this config enables the Access automation path when the account grants the required scopes.'
  })
]);

export const DOCUMENTATION_DRIFT = Object.freeze([
  Object.freeze({
    id: 'zip-hosted-disabled-governance',
    claimFile: 'AGENTS.md',
    claimText: 'Keep ZIP hosted-disabled until R2/private preview acceptance (#45).',
    implementation: 'distribution/release-matrix.json and README mark browser_zip deployed, hosted_beta, owner_live.',
    impact: 'Governance guidance and release truth disagree; WS2 must use the matrix and owner decision, not the AGENTS line.',
    assert: Object.freeze({ file: 'AGENTS.md', includes: 'Keep ZIP hosted-disabled until R2/private preview acceptance (#45).' })
  }),
  Object.freeze({
    id: 'analytics-review-only',
    claimFile: 'docs/POST_LAUNCH_ANALYTICS.md',
    claimText: 'readyForProviderWrite: false',
    implementation: 'onboarding/owner-option-activation.mjs includes analytics in OWNER_KINDS and the execution path calls ensureWebAnalyticsSite then enablePagesAnalytics.',
    impact: 'Docs describe optional analytics as review-only; with owner activation and execution flags on, the owner path can write Pages analytics settings.',
    assert: Object.freeze({ file: 'docs/POST_LAUNCH_ANALYTICS.md', includes: 'readyForProviderWrite: false' })
  }),
  Object.freeze({
    id: 'forms-operator-grant',
    claimFile: 'docs/CUSTOMER_FORM_WORKER.md',
    claimText: 'the #89 cost and privacy row and an operator grant (unchanged)',
    implementation: 'onboarding/owner-option-activation.mjs mints an owner-self grant via owner-self:<approvalId> when owner activation flags are on.',
    impact: 'Operators may believe a separate grant is always required; the owner-self path is code-present but not live-accepted.',
    assert: Object.freeze({ file: 'docs/CUSTOMER_FORM_WORKER.md', includes: 'operator grant (unchanged)' })
  }),
  Object.freeze({
    id: 'execution-flags-committed',
    claimFile: 'docs/APPROVED_EXTENSION_CONSUMER.md',
    claimText: 'These flags are intentionally absent from the checked-in Wrangler configuration',
    implementation: 'onboarding/wrangler.jsonc commits OPTION_EXECUTION_ENABLED and every per-kind option gate as true, so the extension execution endpoint is code-enabled from this config.',
    impact: 'The consumer contract says execution controls stay OFF unless operator-set; a deploy from the committed config would violate that gating. Verify the deployed var before any availability claim.',
    assert: Object.freeze({ file: 'docs/APPROVED_EXTENSION_CONSUMER.md', includes: 'intentionally absent from the checked-in Wrangler configuration' })
  }),
  Object.freeze({
    id: 'assistant-manifest-handoff-defaults-off',
    claimFile: 'docs/design/personal-assistant/m3-hosted-handoff.md',
    claimText: '`OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED` defaults off',
    implementation: 'onboarding/wrangler.jsonc commits OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED as true (enabled by #260 after #257 introduced it false).',
    impact: 'Release notes say the guided handoff pilot stays off by default; a deploy from this config turns the pilot surface on. Verify the deployed var before any availability claim.',
    assert: Object.freeze({
      file: 'docs/design/personal-assistant/m3-hosted-handoff.md',
      includes: '`OPTION_ASSISTANT_MANIFEST_HANDOFF_ENABLED` defaults off'
    })
  }),
  Object.freeze({
    id: 'assistant-access-discovery-defaults-off',
    claimFile: 'docs/design/personal-assistant/m3-hosted-handoff.md',
    claimText: '`OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED` defaults off',
    implementation: 'onboarding/wrangler.jsonc commits OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED as true (enabled by #260 after #257 introduced it false).',
    impact: 'Release notes say Access discovery stays off until Domain confirms eligibility; a deploy from this config requests access-org.read and access.read. Verify the deployed var before any availability claim.',
    assert: Object.freeze({
      file: 'docs/design/personal-assistant/m3-hosted-handoff.md',
      includes: '`OPTION_ASSISTANT_ACCESS_DISCOVERY_ENABLED` defaults off'
    })
  })
]);

export const MEASUREMENT_GAPS = Object.freeze([
  Object.freeze({
    id: 'funnel-steps',
    observed: Object.freeze(['land', 'start_github', 'github_ok', 'start_cloudflare', 'cloudflare_ok', 'account_selected', 'preview', 'zip_preview', 'approve']),
    missing: Object.freeze(['github_app_installed', 'launch_started', 'launch_live', 'launch_failed', 'option_requested', 'option_activated']),
    consequence: 'Owner completion and time-to-live cannot be measured from Analytics Engine; only pre-approval funnel counts exist.',
    source: 'onboarding/funnel-analytics.mjs'
  }),
  Object.freeze({
    id: 'timing',
    observed: Object.freeze(['ZIP upload 95 ms Worker CPU for a 5.19 MiB archive']),
    missing: Object.freeze(['per-step elapsed time', 'retry count per launch', 'provider consent duration']),
    consequence: 'WS2 parity must add duration/retry receipts before claiming an improved journey.',
    source: 'docs/OPTIONAL_SERVICE_BUDGETS.md'
  }),
  Object.freeze({
    id: 'mock-trace-scope',
    observed: Object.freeze([
      'Reproducible ZIP-on mocked trace records owner actions, the atomic file commit and both background transitions'
    ]),
    missing: Object.freeze([
      'Real GitHub and Cloudflare consent duration',
      'Real Pages build and deployment latency',
      'Real Workers CPU and memory at upload and approval'
    ]),
    consequence: 'The trace proves action counts and lifecycle transitions, not production performance or provider behavior.',
    source: 'tests/fixtures/ws1-baseline/zip-trace.mjs'
  })
]);

export const DUPLICATE_PATH_AUDIT = Object.freeze([
  Object.freeze({
    capability: 'publishing',
    primary: 'pipeline/provision-site.mjs + pipeline/verify-site.mjs',
    reuse: Object.freeze(['pipeline/launch-site.mjs (operator CLI)', 'onboarding/run-launch-jobs.mjs']),
    duplicates: Object.freeze([]),
    note: 'Both entry points call the same applyWebsite/verifyWebsite path.'
  }),
  Object.freeze({
    capability: 'assistant-editing',
    primary: 'imported/edits.mjs + imported/pull-request.mjs + pipeline/merge-approved-pr.mjs',
    reuse: Object.freeze(['assistant/edit-flow.mjs']),
    duplicates: Object.freeze([]),
    note: 'assistant/edit-flow.mjs orchestrates the shared imported edit, preview and PR modules instead of defining its own publisher.'
  }),
  Object.freeze({
    capability: 'site-files',
    primary: 'pipeline/site-files-proposal.mjs + pipeline/publish-site-files.mjs',
    reuse: Object.freeze(['onboarding/site-files-flow.mjs', 'site/seo-review-proposal.mjs', 'site/redirect-review-proposal.mjs']),
    duplicates: Object.freeze([]),
    note: 'SEO and redirects share one reviewed file publish path.'
  })
]);

export const BOUNDARIES = Object.freeze({
  ws1Owns: Object.freeze([
    'This baseline inventory and its verification test.',
    'Evidence and owner-effort measurements for existing paths.'
  ]),
  ws2Owns: Object.freeze([
    'Versioned service manifest, typed adapter interface, deterministic identity, lifecycle and receipts.'
  ]),
  ws3Owns: Object.freeze([
    'Least-privilege scopes, tenant fencing, credential lifetime, consent, privacy/retention and replay/revocation.'
  ]),
  notModified: Object.freeze([
    'No shared route, Worker, manifest, migration, OAuth scope, package script or release matrix was changed by WS1.',
    'Any future shared-route change needs Domain #2 coordination and the #83/#165 boundary agreement.'
  ]),
  coordination: Object.freeze({
    issue83: 'Architecture/orchestration; no change without agreement.',
    issue165: 'Customer-owned assistant design; WS1 records its existing state only.',
    issue2: 'Domain/OAuth owns provider permissions, secrets and production.'
  })
});

// ---------------------------------------------------------------------------
// Derived metrics
// ---------------------------------------------------------------------------

export function deriveJourneyCounts(journeyEntry) {
  if (!journeyEntry || !Array.isArray(journeyEntry.steps))
    throw new TypeError('Journey must have a steps array');
  const steps = journeyEntry.steps;
  const owned = steps.filter(s => s.shared !== true);
  const count = (predicate) => owned.filter(predicate).length;
  const isRequired = (s) => s.required === true;
  const clicks = count(s => s.kind === 'click');
  const requiredClicks = count(s => s.kind === 'click' && isRequired(s));
  const conditionalClicks = count(s => s.kind === 'click' && s.conditional === true);
  const optionalClicks = clicks - requiredClicks - conditionalClicks;
  const providerApprovals = count(s => s.kind === 'provider-approval' && isRequired(s));
  const manualInputs = count(s => s.kind === 'manual-input' && isRequired(s));
  const optionalManualInputs = count(s => s.kind === 'manual-input' && !isRequired(s));
  const systemSteps = count(s => s.kind === 'system');
  const sharedSteps = steps.length - owned.length;
  const dashboards = [...new Set(owned
    .filter(s => s.kind === 'manual-input' && isRequired(s) && typeof s.dashboard === 'string')
    .map(s => s.dashboard))].sort();
  return Object.freeze({
    clicks,
    requiredClicks,
    optionalClicks,
    conditionalClicks,
    providerApprovals,
    manualInputs,
    optionalManualInputs,
    systemSteps,
    sharedSteps,
    effort: requiredClicks + providerApprovals + manualInputs,
    dashboards: Object.freeze(dashboards)
  });
}

export function primaryJourney(service) {
  const key = service?.journeys?.primary;
  const entry = key ? service.journeys[key] : null;
  if (!entry) throw new Error('Service ' + service?.id + ' has no primary journey');
  return Object.freeze({ key, entry, counts: deriveJourneyCounts(entry) });
}

export function summarizeService(service) {
  const primary = primaryJourney(service);
  return Object.freeze({
    id: service.id,
    label: service.label,
    status: service.status,
    primaryJourney: primary.key,
    counts: primary.counts,
    journeyKeys: Object.freeze(Object.keys(service.journeys).filter(key => key !== 'primary')),
    scopes: service.scopes,
    errorCount: service.errors.length,
    moduleCount: service.modules.length,
    parityCeilings: service.parity.ceilings
  });
}

export function summarizeBaseline() {
  const services = SERVICES.map(summarizeService);
  return Object.freeze({
    version: BASELINE_VERSION,
    date: BASELINE_DATE,
    commit: BASELINE_COMMIT,
    serviceCount: services.length,
    services: Object.freeze(services),
    totalPrimaryEffort: services.reduce((sum, s) => sum + s.counts.effort, 0),
    hostedBeta: Object.freeze(services.filter(s => s.status.availability === 'hosted_beta').map(s => s.id)),
    notAvailable: Object.freeze(services.filter(s => s.status.availability === 'not_available').map(s => s.id))
  });
}

export function findService(id) {
  return SERVICES.find(service => service.id === id) ?? null;
}

function pad(value, width) {
  const text = String(value);
  return text + ' '.repeat(Math.max(0, width - text.length));
}

export function renderMarkdownSummary() {
  const rows = [['Service', 'Availability', 'Verification', 'Clicks', 'Approvals', 'Manual', 'Effort']];
  for (const service of SERVICES.map(summarizeService)) {
    rows.push([
      service.id,
      service.status.availability,
      service.status.verification,
      service.counts.requiredClicks,
      service.counts.providerApprovals,
      service.counts.manualInputs,
      service.counts.effort
    ]);
  }
  const widths = rows[0].map((_, index) => Math.max(...rows.map(row => String(row[index]).length)));
  return rows.map((row, index) => {
    const line = '| ' + row.map((cell, column) => pad(cell, widths[column])).join(' | ') + ' |';
    if (index !== 0) return line;
    return line + '\n| ' + widths.map(width => '-'.repeat(width)).join(' | ') + ' |';
  }).join('\n');
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  if (process.argv.includes('--json')) {
    process.stdout.write(JSON.stringify(summarizeBaseline(), null, 2) + '\n');
  } else {
    process.stdout.write(renderMarkdownSummary() + '\n');
  }
}
