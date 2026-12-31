// WS25 approved offline adapter contract: onboarding/business brief -> site-spec
// (M5 hub #313, work thread #399; depends on WS24 and WS23).
//
// Pure data/constants. No Node built-ins, network, filesystem, provider
// bindings or publication actions live in this file. The adapter is opt-in
// behind the WS23 native site-spec config and stays inside the WS24 approved
// offline static scope.

export const WS25_SCHEMA = 'launch-and-own/ws25-approved';
export const WS25_VERSION = 1;
export const WS25_ADAPTER_SCHEMA = 'launch-and-own/ws25-brief-to-site-spec';
export const WS25_ADAPTER_VERSION = 1;
export const WS25_BRIEF_SCHEMA = 'launch-and-own/onboarding-business-brief';
export const WS25_BRIEF_VERSION = 1;
export const WS25_VALIDATION_SCHEMA = 'launch-and-own/ws25-brief-validation';
export const WS25_VALIDATION_VERSION = 1;
export const WS25_RESULT_SCHEMA = 'launch-and-own/ws25-adapted-site-spec';
export const WS25_RESULT_VERSION = 1;
export const WS25_ERROR_SCHEMA = 'launch-and-own/ws25-adapter-error';
export const WS25_ERROR_VERSION = 1;
export const WS25_CLI_SCHEMA = 'launch-and-own/ws25-cli';
export const WS25_CLI_VERSION = 1;

export const WS25_NOTICE =
  'WS25 adapts an onboarding/business brief into a validated version 2 site-spec offline. AI drafting is optional and reuses the existing site/draft-site.mjs provider abstraction; manual configuration never requires AI. This slice adds no route, Worker import, config key, migration, provider binding, publication or second publishing stack.';

// Same scope approved by WS24 for private offline static review/export.
export const WS25_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';

// Exact copy of the private WS24 parseSpec policy: a narrower pattern here would
// return specs that WS24 review refuses. Tests fail if the copies drift.
export const WS25_UNSAFE_TEXT = /[<>\u0000-\u001f\u007f\uD800-\uDFFF]|(?:javascript|data|vbscript|file|https?)\s*:|^\s*\/\//iu;
export const WS25_SECRET_TEXT = /(?:gh[pousr]_|github_pat_|cf(?:at|ut|k)_|v1\.0-[0-9a-f]{24}-|0x4AAAAAAA|sk-|AKIA|Bearer\s+|PRIVATE KEY|(?:token|secret|password|api[_-]?key)\s*[:=])/i;

export const WS25_SCOPE = Object.freeze({
  milestone: 'M5 — Launch & Own integration and standalone customer-owned export',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workThread: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/399',
  workstream: 'WS25 — approved offline adapter from onboarding/business brief to site-spec',
  approvedScope: WS25_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-adapter-slice',
  productionWired: false,
  productionSideEffects: false
});

export const WS25_LIMITS = Object.freeze({
  nameMaxChars: 80,
  descriptionMinChars: 20,
  descriptionMaxChars: 1400,
  taglineMaxChars: 140,
  aboutMaxChars: 650,
  servicesMaxItems: 6,
  serviceMaxChars: 85,
  contactEmailMaxChars: 254,
  maxModules: 40
});

// The adapter only accepts the reviewed default WS5 module registry. Custom
// or extended registries would escape the WS24 approved static-only scope.
export const WS25_REGISTRY_POLICY = Object.freeze({
  registry: 'DEFAULT_MODULE_REGISTRY',
  registryId: 'launch-and-own/default-registry',
  allowedModules: 'only modules registered in the default WS5 registry',
  excludedModules: Object.freeze(['contact.form']),
  customRegistry: 'refused'
});

export const WS25_BRIEF_ALLOWED_KEYS = Object.freeze([
  'schema',
  'version',
  'source',
  'name',
  'description',
  'tagline',
  'about',
  'services',
  'contactEmail',
  'theme',
  'preset',
  'colorMode',
  'density',
  'layout',
  'modules'
]);

export const WS25_OPTION_ALLOWED_KEYS = Object.freeze([
  'config',
  'registry',
  'env',
  'useAi',
  'source'
]);

export const WS25_MODULE_ALLOWED_KEYS = Object.freeze(['id', 'page']);

// Explicit deterministic mapping of the existing onboarding color themes to
// reviewed WS2 presets/color modes. The legacy renderer keeps its own themes
// unchanged; this mapping only applies to the opt-in native site-spec adapter.
export const WS25_LEGACY_THEME_MAP = Object.freeze({
  ocean: Object.freeze({ preset: 'signal', colorMode: 'light' }),
  forest: Object.freeze({ preset: 'fieldnote', colorMode: 'light' }),
  sunset: Object.freeze({ preset: 'fieldnote', colorMode: 'dark' }),
  graphite: Object.freeze({ preset: 'signal', colorMode: 'dark' })
});

export const WS25_SUPPORTED_LAYOUTS = Object.freeze(['single-page']);

export const WS25_AI_POLICY = Object.freeze({
  optional: true,
  optInOption: 'useAi',
  providerAbstraction: 'site/draft-site.mjs',
  providerExports: Object.freeze(['aiDraftConfigured', 'draftSiteFromBrief', 'SITE_DRAFT_SCHEMA']),
  configurationCheck: 'aiDraftConfigured(env) requires env.AI.run and a validated env.SITE_AI_MODEL',
  modelPattern: '^@(?:cf|hf)/[a-zA-Z0-9._/-]{5,130}$',
  calledOnlyWhen: 'useAi is true, a copy field is missing, aiDraftConfigured(env) is true and the brief description is valid',
  manualWorksWithoutAi: true,
  modelFields: Object.freeze(['tagline', 'about', 'services']),
  customerOwnedFields: Object.freeze(['name', 'contactEmail', 'preset', 'colorMode', 'density', 'layout', 'modules']),
  secretsOrContactEmailSentToModel: false,
  outputTrust: 'model output is untrusted structured data validated before it reaches the site-spec'
});

export const WS25_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  invalidOption: 'invalid_option',
  callbackNotAccepted: 'callback_not_accepted',
  adapterDisabled: 'adapter_disabled',
  adapterConfigInvalid: 'adapter_config_invalid',
  importedZipSeparate: 'imported_zip_separate',
  unknownSource: 'unknown_source',
  registryNotApproved: 'registry_not_approved',
  invalidRegistry: 'invalid_registry',
  invalidBrief: 'invalid_brief',
  briefRequired: 'brief_required',
  unknownField: 'unknown_field',
  invalidType: 'invalid_type',
  nameRequired: 'name_required',
  nameTooLong: 'name_too_long',
  descriptionTooLong: 'description_too_long',
  descriptionRequiredForAi: 'description_required_for_ai',
  taglineTooLong: 'tagline_too_long',
  aboutTooLong: 'about_too_long',
  servicesInvalidType: 'services_invalid_type',
  servicesTooMany: 'services_too_many',
  serviceEmpty: 'service_empty',
  serviceTooLong: 'service_too_long',
  contactEmailInvalid: 'contact_email_invalid',
  unknownTheme: 'unknown_theme',
  unsupportedPreset: 'unsupported_preset',
  unsupportedColorMode: 'unsupported_color_mode',
  unsupportedDensity: 'unsupported_density',
  unsupportedLayout: 'unsupported_layout',
  modulesInvalidType: 'modules_invalid_type',
  moduleEntryInvalid: 'module_entry_invalid',
  moduleFieldNotAllowed: 'module_field_not_allowed',
  moduleNotRegistered: 'module_not_registered',
  moduleNotApproved: 'module_not_approved',
  unknownModulePage: 'unknown_module_page',
  unsafeContent: 'unsafe_content',
  secretDetected: 'secret_detected',
  aiNotConfigured: 'ai_not_configured',
  aiProviderFailed: 'ai_provider_failed',
  aiRequiresAsync: 'ai_requires_async',
  siteSpecInvalid: 'site_spec_invalid'
});

export const WS25_CONTRACT = Object.freeze({
  schema: WS25_SCHEMA,
  version: WS25_VERSION,
  status: WS25_SCOPE.implementationStatus,
  approvedScope: WS25_APPROVED_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Add an approved offline adapter from an onboarding/business brief to a validated site-spec. AI is optional and reuses the existing provider abstraction and module registry; structured data only with schema validation and explicit errors; manual configuration works without AI. Current one-page and ZIP paths remain backwards compatible.',
  notice: WS25_NOTICE,
  scope: WS25_SCOPE,
  limits: WS25_LIMITS,
  registryPolicy: WS25_REGISTRY_POLICY,
  aiPolicy: WS25_AI_POLICY,
  legacyThemeMap: WS25_LEGACY_THEME_MAP,
  errorCodes: WS25_ERROR_CODES
});

export const WS25_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws25-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws23-verify@1',
    'ws24-security@1',
    'site/draft-site.mjs'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  providerCalls: 'only inside existing site/draft-site.mjs draftSiteFromBrief when useAi is true and a configured env is supplied by the caller',
  providerBindingsAdded: Object.freeze([]),
  exportWrites: false,
  publicationActions: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false,
  changesExistingOnePageOrZipPaths: false
});

// Proposed wiring patch for the wiring stream. WS25 edits no shared file.
export const WS25_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS25 approved brief-to-site-spec adapter after the existing WS23/WS24 exports.',
    before: "export * from './ws23-verify/index.js';\n",
    after: "export * from './ws23-verify/index.js';\nexport * from './ws24-security/index.js';\nexport * from './ws25-approved/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS25 export and scoped offline CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws23": "./src/ws23-verify/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws23": "node ./src/ws23-verify/cli.js"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws23": "./src/ws23-verify/index.js",',
      '    "./ws24": "./src/ws24-security/index.js",',
      '    "./ws25": "./src/ws25-approved/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws23": "node ./src/ws23-verify/cli.js",',
      '    "ws24": "node ./src/ws24-security/index.js",',
      '    "ws25": "node ./src/ws25-approved/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed WS23 .js ESM allowlist with ws24-security/ws25-approved and the existing site/draft-site.mjs provider abstraction used by WS25, without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws24-security\\/[a-z0-9-]+\\.js|\\.\\.\\/ws24-security\\/[a-z0-9-]+\\.js|\\.\\/ws25-approved\\/[a-z0-9-]+\\.js|\\.\\.\\/ws25-approved\\/[a-z0-9-]+\\.js|\\.\\.\\/\\.\\.\\/\\.\\.\\/\\.\\.\\/site\\/draft-site\\.mjs|'
  }),
  Object.freeze({
    file: 'docs/M5_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Record the WS25 adapter entry, allowed paths, offline CLI usage, WS24 scope binding and verification commands.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m5-website-wiring-check.mjs',
    action: 'create',
    what: 'Guard the WS25 export/script wiring through the existing root tests/*-check.mjs npm test glob.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws25-approved/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS25_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws25-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws25-approved/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws25-approved/*.test.mjs',
    'node packages/site-spec/src/ws25-approved/cli.js --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json --enable',
    'npm --prefix packages/site-spec test',
    'npm test'
  ])
});
