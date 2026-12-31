// WS28 contact integration adapter contract (M5 hub #313, work thread #402;
// depends on WS24 and WS25).
//
// Pure data/constants. Reuses the existing approved contact-form interfaces
// from #88/#89/#237 (WS3 validateContactFormAttachment, WS7 standard contact
// fields, customer form Worker protections and #89 cost/privacy limits).
// No Node built-ins, DOM globals, network calls, provider bindings, Worker
// creation, export writes or publication actions live in this file. Mock and
// opt-in scope only.

export const WS28_SCHEMA = 'launch-and-own/ws28-contact';
export const WS28_VERSION = 1;
export const WS28_CONFIG_SCHEMA = 'launch-and-own/ws28-contact-config';
export const WS28_CONFIG_VERSION = 1;
export const WS28_INTEGRATION_SCHEMA = 'launch-and-own/ws28-contact-integration';
export const WS28_INTEGRATION_VERSION = 1;
export const WS28_CONFIG_VALIDATION_SCHEMA = 'launch-and-own/ws28-contact-config-validation';
export const WS28_CONFIG_VALIDATION_VERSION = 1;
export const WS28_FIELDS_SCHEMA = 'launch-and-own/ws28-contact-fields';
export const WS28_FIELDS_VERSION = 1;
export const WS28_SUBMISSION_SCHEMA = 'launch-and-own/ws28-contact-submission';
export const WS28_SUBMISSION_VERSION = 1;
export const WS28_STORE_SCHEMA = 'launch-and-own/ws28-contact-mock-store';
export const WS28_STORE_VERSION = 1;
export const WS28_STATE_SCHEMA = 'launch-and-own/ws28-contact-state';
export const WS28_STATE_VERSION = 1;
export const WS28_PAGE_SCHEMA = 'launch-and-own/ws28-contact-page';
export const WS28_PAGE_VERSION = 1;
export const WS28_VERIFICATION_SCHEMA = 'launch-and-own/ws28-contact-verification';
export const WS28_VERIFICATION_VERSION = 1;
export const WS28_ERROR_SCHEMA = 'launch-and-own/ws28-contact-error';
export const WS28_ERROR_VERSION = 1;
export const WS28_TOOLKIT_SCHEMA = 'launch-and-own/ws28-contact-toolkit';
export const WS28_TOOLKIT_VERSION = 1;
export const WS28_CLI_SCHEMA = 'launch-and-own/ws28-cli';
export const WS28_CLI_VERSION = 1;

export const WS28_NOTICE =
  'WS28 adapts an opt-in contact integration onto the existing approved forms/toolkit interfaces (#88/#89/#237). It distinguishes unconfigured/demo from submitted/verified states, validates the standard contact fields, renders accessible success/error markup and enforces provider-declared antispam/rate protections in an offline mock. It creates no form Worker, sends no messages, makes no provider calls and performs no export or publication.';

// Same private offline static scope approved by WS24. WS28 does not widen what
// WS24 review accepts; the contact attachment stays a caller-supplied adapter.
export const WS28_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';

export const WS28_SCOPE = Object.freeze({
  milestone: 'M5 — Launch & Own integration and standalone customer-owned export',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workThread: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/402',
  workstream: 'WS28 — contact integration adapter using approved forms/toolkit interfaces when enabled',
  approvedScope: WS28_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-contact-adapter-slice',
  productionWired: false,
  productionSideEffects: false,
  mockOnly: true
});

// Exact standard contact fields from the WS7 forms adapter (onboarding/ws7-forms/standard-form.mjs)
// and the WS15 contact.split-form renderer. Field lengths match the existing
// standard form maxlength attributes and the customer Worker's 4,000-char cap.
export const WS28_FIELDS = Object.freeze(['name', 'email', 'message']);

export const WS28_FIELD_LIMITS = Object.freeze({
  name: 120,
  email: 254,
  message: 4000
});

// #89 forms cost/privacy ranges. Kept in sync with
// pipeline/forms-cost-privacy-approval.mjs and pipeline/forms-provider-plan.mjs.
export const WS28_LIMIT_RANGES = Object.freeze({
  retentionDays: Object.freeze({ min: 1, max: 365 }),
  maxSubmissionsPerDay: Object.freeze({ min: 1, max: 1000 }),
  maxBodyBytes: Object.freeze({ min: 256, max: 65536 })
});

export const WS28_LIMIT_KEYS = Object.freeze(['retentionDays', 'maxSubmissionsPerDay', 'maxBodyBytes']);
export const WS28_CONSENT_KEYS = Object.freeze(['costApproved', 'privacyApproved']);
export const WS28_CONFIG_ALLOWED_KEYS = Object.freeze([
  'schema',
  'version',
  'enabled',
  'mode',
  'provider',
  'contactForm',
  'limits',
  'consent'
]);

export const WS28_DEFAULT_CONFIG = Object.freeze({
  schema: WS28_CONFIG_SCHEMA,
  version: WS28_CONFIG_VERSION,
  enabled: false,
  mode: 'live',
  provider: 'customer-forms',
  contactForm: null,
  limits: null,
  consent: null
});

export const WS28_MODES = Object.freeze(['live', 'demo']);
export const WS28_STATES = Object.freeze(['unconfigured', 'demo', 'configured']);
export const WS28_VIEW_STATES = Object.freeze(['unconfigured', 'demo', 'idle', 'error', 'submitted', 'verified']);
export const WS28_SUBMISSION_STATES = Object.freeze(['unconfigured', 'demo', 'submitted', 'verified']);
export const WS28_DELIVERY_STATES = Object.freeze(['submitted', 'verified']);
export const WS28_LIFECYCLE_STATES = Object.freeze(['unconfigured', 'demo', 'configured', 'submitted', 'verified']);

export const WS28_TURNSTILE_TOKEN_FIELD = 'cf-turnstile-response';
export const WS28_SITEVERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Supported provider descriptors. Only the existing approved customer-owned
// Cloudflare form Worker path is supported: WS3 contact attachment, WS7/WS15
// standard fields, server-side Turnstile Siteverify, atomic per-hostname daily
// quota and retention cleanup. Other providers are refused rather than faked.
export const WS28_PROVIDERS = Object.freeze({
  'customer-forms': Object.freeze({
    id: 'customer-forms',
    label: 'Customer-owned Cloudflare form Worker',
    compatibility: 'github#88 + github#89 + github#237 (WS3/WS7/WS15 contact form contract)',
    expectedAttachment: Object.freeze({ scope: 'src/ws3-define/safety.mjs#validateContactFormAttachment', fields: WS28_FIELDS }),
    interfaces: Object.freeze({
      attachment: 'src/ws3-define/safety.mjs validateContactFormAttachment',
      standardFields: 'onboarding/ws7-forms/standard-form.mjs STANDARD_FORM_FIELDS',
      workerProtections: 'pipeline/customer-form-worker-source.mjs',
      costPrivacyLimits: 'pipeline/forms-cost-privacy-approval.mjs #89',
      providerPlan: 'pipeline/forms-provider-plan.mjs isCustomerFormsDatabaseId',
      turnstileReview: 'pipeline/turnstile-form-review.mjs #88',
      liveEvidence: 'onboarding/ws7-forms/proof.mjs verifyFormsLiveEvidence'
    }),
    protections: Object.freeze({
      antispam: Object.freeze({
        kind: 'turnstile',
        widget: true,
        serverSiteverify: true,
        requiredByProvider: true,
        tokenField: WS28_TURNSTILE_TOKEN_FIELD,
        tokenMinChars: 8,
        tokenMaxChars: 2048,
        singleUseToken: true,
        hostnameMatch: true,
        siteverifyEndpoint: WS28_SITEVERIFY_ENDPOINT
      }),
      rate: Object.freeze({
        kind: 'customer-d1-daily-quota',
        scope: 'per-hostname-per-day',
        atomicStorage: true,
        boundedBody: true,
        retentionPurge: true,
        limits: WS28_LIMIT_KEYS
      })
    })
  })
});

export const WS28_SUPPORTED_PROVIDERS = Object.freeze(Object.keys(WS28_PROVIDERS));

export const WS28_COPY = Object.freeze({
  unconfigured: 'The online contact form is currently unavailable.',
  demo: 'Demo only: this contact form is not connected and does not send messages.',
  demoDetail: 'No message can be submitted from this offline demo.',
  submitted: 'Thanks, your message was submitted. Delivery is not verified yet.',
  verified: 'Simulation only: the mock submission matched the supplied evidence. No message was delivered.',
  simulatedNote: 'Offline mock only: nothing was sent and no provider was called.',
  errorSummary: 'Your message was not sent. Check the form and try again.',
  fieldErrors: Object.freeze({
    name_required: 'Enter your name.',
    name_too_long: 'Name is too long.',
    name_invalid: 'Enter a valid name.',
    email_required: 'Enter your email address.',
    email_invalid: 'Enter a valid email address.',
    email_too_long: 'Email address is too long.',
    message_required: 'Enter a message.',
    message_too_long: 'Message is too long.',
    message_invalid: 'Enter a valid message.',
    unsafe_content: 'Remove markup, links or unsafe characters.',
    secret_detected: 'Remove credentials or secret-like text.',
    turnstile_token_required: 'Complete the spam check and try again.',
    turnstile_token_invalid: 'Complete the spam check and try again.',
    turnstile_token_reuse: 'This form was already submitted. Reload the page and try again.',
    daily_quota_exhausted: 'The form is temporarily unavailable. Please try again later.',
    body_too_large: 'Your message is too long.'
  }),
  defaultFieldError: 'Check this field and try again.',
  submitLabel: 'Send message',
  heading: 'Contact',
  pageTitle: 'Contact',
  pageDescription: 'Contact page'
});

export const WS28_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  invalidConfig: 'invalid_config',
  invalidConfigSchema: 'invalid_config_schema',
  invalidConfigVersion: 'invalid_config_version',
  unknownConfigField: 'unknown_config_field',
  callbackNotAccepted: 'callback_not_accepted',
  invalidEnabled: 'invalid_enabled',
  invalidMode: 'invalid_mode',
  unsupportedProvider: 'unsupported_provider',
  demoProviderConfigNotAllowed: 'demo_provider_config_not_allowed',
  contactFormRequired: 'contact_form_required',
  invalidContactForm: 'invalid_contact_form',
  limitsRequired: 'limits_required',
  invalidLimits: 'invalid_limits',
  consentRequired: 'consent_required',
  invalidConsent: 'invalid_consent',
  invalidIntegration: 'invalid_integration',
  invalidContactEmail: 'invalid_contact_email',
  contactNotConfigured: 'contact_not_configured',
  demoNotSubmittable: 'demo_not_submittable',
  invalidFields: 'invalid_fields',
  invalidSubmission: 'invalid_submission',
  unknownField: 'unknown_field',
  invalidType: 'invalid_type',
  nameRequired: 'name_required',
  nameInvalid: 'name_invalid',
  nameTooLong: 'name_too_long',
  emailRequired: 'email_required',
  emailInvalid: 'email_invalid',
  emailTooLong: 'email_too_long',
  messageRequired: 'message_required',
  messageInvalid: 'message_invalid',
  messageTooLong: 'message_too_long',
  unsafeContent: 'unsafe_content',
  secretDetected: 'secret_detected',
  turnstileTokenRequired: 'turnstile_token_required',
  turnstileTokenInvalid: 'turnstile_token_invalid',
  turnstileTokenTooLong: 'turnstile_token_too_long',
  turnstileTokenReuse: 'turnstile_token_reuse',
  dailyQuotaExhausted: 'daily_quota_exhausted',
  bodyTooLarge: 'body_too_large',
  invalidStore: 'invalid_store',
  invalidView: 'invalid_view',
  invalidErrors: 'invalid_errors',
  invalidHeading: 'invalid_heading',
  invalidSubmitLabel: 'invalid_submit_label',
  renderInvalid: 'render_invalid',
  verificationFailed: 'verification_failed',
  workerMismatch: 'worker_mismatch',
  sitekeyMismatch: 'sitekey_mismatch',
  submissionMismatch: 'submission_mismatch',
  invalidEvidence: 'invalid_evidence',
  invalidNow: 'invalid_now',
  unexpectedError: 'unexpected_error'
});

export const WS28_INTERFACES = Object.freeze({
  contactAttachment: 'src/ws3-define/safety.mjs:validateContactFormAttachment',
  safeText: 'src/ws3-define/safety.mjs:validateSafeText',
  email: 'src/ws3-define/safety.mjs:validateEmailAddress',
  escapedHtml: 'src/ws3-define/safety.mjs:escapeHtml',
  renderedHtmlCheck: 'src/ws3-define/safety.mjs:validateRenderedHtml',
  standardFields: 'onboarding/ws7-forms/standard-form.mjs:STANDARD_FORM_FIELDS',
  customerFormDatabase: 'pipeline/forms-provider-plan.mjs:isCustomerFormsDatabaseId',
  costPrivacyReview: 'pipeline/forms-cost-privacy-approval.mjs:buildFormsCostPrivacyReview',
  turnstileFormReview: 'pipeline/turnstile-form-review.mjs:buildTurnstileFormReviewPlan',
  contactFormsCapability: 'pipeline/turnstile-form-review.mjs:projectContactFormsCapability',
  liveEvidence: 'onboarding/ws7-forms/proof.mjs:verifyFormsLiveEvidence',
  siteSpecAdapter: 'packages/site-spec/src/ws23-verify/adapter.js:resolveNativeSiteSpecAdapter',
  ws24ReviewScope: 'packages/site-spec/src/ws24-security/index.js:review',
  ws25BriefAdapter: 'packages/site-spec/src/ws25-approved/index.js:adaptBriefToSiteSpec'
});

export const WS28_POLICY = Object.freeze({
  optIn: 'Default config is disabled/unconfigured; enabled live mode requires schema/version, provider "customer-forms", a WS3-validated contactForm attachment, #89 limits and cost/privacy consent.',
  demo: 'Demo mode is explicit, never sends and never becomes submitted/verified.',
  unconfigured: 'Without opt-in there is no form, no action, no Turnstile sitekey/script, no success text and no submission.',
  provider: 'Only the existing customer-owned Cloudflare form Worker path is supported. Unsupported providers are refused; no second form service is invented.',
  fields: 'The standard contact fields (name, email, message) are validated with the frozen WS3 safe-text/email validators plus the WS24 content/secret policy before any mock acceptance.',
  protections: 'Protections are taken from the supported provider descriptor: Turnstile with server-side Siteverify and single-use tokens, plus the #89 atomic daily quota, body byte cap and retention window.',
  states: 'unconfigured and demo are distinct from configured idle; submitted means validated and accepted by the offline mock only; verified requires the existing WS7 live-evidence correlation (server Siteverify + owner inbox readback + exact review/receipt/publication binding).',
  accessible: 'Labels are visible and linked by for/id, required fields are marked, success uses role="status" and errors use role="alert" with fixed safe copy. No fake success is rendered in idle/unconfigured/demo/error states.',
  noSideEffects: 'No form Worker creation, Cloudflare/GitHub/provider calls, external sends, filesystem writes, exports, publications or callback invocations exist in this slice.',
  promotion: 'A verified local/mocked correlation never promotes availability; live service acceptance and owner approval remain required.'
});

export const WS28_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws28-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws15-conversion@1',
    'ws23-verify@1',
    'ws24-security@1',
    'ws25-approved@1',
    'onboarding/ws7-forms/standard-form.mjs',
    'onboarding/ws7-forms/proof.mjs',
    'pipeline/forms-provider-plan.mjs',
    'pipeline/forms-cost-privacy-approval.mjs',
    'pipeline/turnstile-form-review.mjs'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./toolkit.js', './cli.js']),
  providerCalls: Object.freeze([]),
  formWorkerCreation: false,
  externalSends: false,
  exportWrites: false,
  publicationActions: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false,
  changesExistingOnePageOrZipPaths: false
});

export const WS28_CONTRACT = Object.freeze({
  schema: WS28_SCHEMA,
  version: WS28_VERSION,
  status: WS28_SCOPE.implementationStatus,
  approvedScope: WS28_APPROVED_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Contact integration adapter: use existing approved forms/toolkit interfaces (#88/#89/#237) when enabled, distinguish unconfigured/demo vs submitted/verified, use validated fields/accessible success/error, antispam/rate protections by supported provider. Mock tests and opt-in scope only; no form Worker creation, external sends or provider calls in this epic.',
  notice: WS28_NOTICE,
  scope: WS28_SCOPE,
  fields: WS28_FIELDS,
  fieldLimits: WS28_FIELD_LIMITS,
  limitRanges: WS28_LIMIT_RANGES,
  providers: WS28_PROVIDERS,
  supportedProviders: WS28_SUPPORTED_PROVIDERS,
  states: WS28_STATES,
  deliveryStates: WS28_DELIVERY_STATES,
  lifecycleStates: WS28_LIFECYCLE_STATES,
  views: WS28_VIEW_STATES,
  copy: WS28_COPY,
  interfaces: WS28_INTERFACES,
  policy: WS28_POLICY,
  errorCodes: WS28_ERROR_CODES
});

// Proposed wiring patch for the wiring stream. WS28 edits no shared file.
export const WS28_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS28 contact integration adapter after the WS25 approved brief adapter. The Node-only toolkit/CLI files are not part of the pure re-export.',
    before: "export * from './ws25-approved/index.js';\n",
    after: "export * from './ws25-approved/index.js';\nexport * from './ws28-contact/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS28 export and scoped offline CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws25": "./src/ws25-approved/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws25": "node ./src/ws25-approved/cli.js"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws25": "./src/ws25-approved/index.js",',
      '    "./ws28": "./src/ws28-contact/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws25": "node ./src/ws25-approved/cli.js",',
      '    "ws28": "node ./src/ws28-contact/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed M5 .js ESM allowlist with ws28-contact plus the existing approved forms interfaces it imports (WS3/WS7 standard form, forms provider plan, design system button and the Node-only WS7 proof bridge), without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws28-contact\\/[a-z0-9-]+\\.js|\\.\\.\\/ws28-contact\\/[a-z0-9-]+\\.js|\\.\\.\\/\\.\\.\\/design-system\\/index\\.mjs|\\.\\.\\/\\.\\.\\/\\.\\.\\/\\.\\.\\/onboarding\\/ws7-forms\\/standard-form\\.mjs|\\.\\.\\/\\.\\.\\/\\.\\.\\/\\.\\.\\/onboarding\\/ws7-forms\\/proof\\.mjs|\\.\\.\\/\\.\\.\\/\\.\\.\\/\\.\\.\\/pipeline\\/forms-provider-plan\\.mjs|\\.\\.\\/\\.\\.\\/\\.\\.\\/\\.\\.\\/pipeline\\/forms-cost-privacy-approval\\.mjs|\\.\\.\\/\\.\\.\\/\\.\\.\\/\\.\\.\\/pipeline\\/turnstile-form-review\\.mjs|'
  }),
  Object.freeze({
    file: 'docs/M5_WEBSITE_WIRING.md',
    action: 'update',
    what: 'Record the WS28 contact adapter entry, supported provider and existing interfaces, opt-in config/mock/verification usage, offline CLI commands and verification commands. Note the Node-only toolkit bridge is excluded from the pure re-export.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m5-website-wiring-check.mjs',
    action: 'update',
    what: 'Guard the WS28 export/script wiring and that the pure index does not import Node built-ins or provider bindings.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws28-contact/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS28_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws28-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws28-contact/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws28-contact/*.test.mjs',
    'node packages/site-spec/src/ws28-contact/cli.js demo',
    'npm --prefix packages/site-spec test',
    'npm test'
  ])
});
