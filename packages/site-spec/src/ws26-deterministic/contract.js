// WS26 deterministic generation and exact preview contract (M5 hub #313,
// work thread #400; depends on WS23/WS24/WS25).
//
// Pure data/constants. No Node built-ins, filesystem writes, network calls,
// provider bindings or publication actions live in this file. Generation uses
// the existing WS24 review gate and WS6 static composition exporter; writing is
// confined to a local preview directory or an explicit WS24-approved sink.

export const WS26_SCHEMA = 'launch-and-own/ws26-deterministic';
export const WS26_VERSION = 1;
export const WS26_BUILD_MANIFEST_SCHEMA = 'launch-and-own/ws26-build-manifest';
export const WS26_BUILD_MANIFEST_VERSION = 1;
export const WS26_PREVIEW_SCHEMA = 'launch-and-own/ws26-exact-preview';
export const WS26_PREVIEW_VERSION = 1;
export const WS26_VERIFICATION_SCHEMA = 'launch-and-own/ws26-preview-verification';
export const WS26_VERIFICATION_VERSION = 1;
export const WS26_ERROR_SCHEMA = 'launch-and-own/ws26-error';
export const WS26_ERROR_VERSION = 1;
export const WS26_CLI_SCHEMA = 'launch-and-own/ws26-cli';
export const WS26_CLI_VERSION = 1;
export const WS26_ROUTE_MANIFEST_SCHEMA = 'launch-and-own/ws26-route-manifest';
export const WS26_ROUTE_MANIFEST_VERSION = 1;
export const WS26_ASSET_MANIFEST_SCHEMA = 'launch-and-own/ws26-asset-manifest';
export const WS26_ASSET_MANIFEST_VERSION = 1;
export const WS26_BUILD_HASH_SCHEMA = 'launch-and-own/ws26-build-hash';
export const WS26_BUILD_HASH_VERSION = 1;
export const WS26_DIRECTORY_VERIFICATION_SCHEMA = 'launch-and-own/ws26-directory-verification';
export const WS26_DIRECTORY_VERIFICATION_VERSION = 1;

export const WS26_NOTICE =
  'WS26 generates deterministic modular static output and an exact preview from approved WS25 site-spec output using the existing WS24 review/export gate and WS6 static composition exporter. Preview output is local and private, is not owner approval and is never published. The legacy manual/ZIP paths remain separate and unchanged.';

export const WS26_LOCAL_PREVIEW_NOTICE =
  'This is an offline deterministic preview, not an approved export, publication or deployed website.';

export const WS26_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';
export const WS26_PREVIEW_MANIFEST_FILE = 'preview-manifest.json';

export const WS26_SCOPE = Object.freeze({
  milestone: 'M5 — Launch & Own integration and standalone customer-owned export',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workThread: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/400',
  workstream: 'WS26 — deterministic generation and exact preview from approved modular output',
  approvedScope: WS26_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-deterministic-preview-slice',
  productionWired: false,
  productionSideEffects: false,
  routesChanged: false,
  hostedChanges: false,
  publicationImplemented: false
});

export const WS26_LIMITS = Object.freeze({
  maxBriefBytes: 16000,
  maxHostBytes: 32768,
  maxSpecBytes: 65536,
  maxOutputJsonBytes: 131072,
  maxManifestBytes: 262144,
  maxFiles: 32,
  maxFileBytes: 262144,
  maxTenantChars: 200,
  maxIdentityChars: 200,
  hostJsonIndent: 2
});

export const WS26_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  callbackNotAccepted: 'callback_not_accepted',
  hostRequired: 'host_required',
  invalidHost: 'invalid_host',
  invalidApprovedOutput: 'invalid_approved_output',
  approvedOutputMismatch: 'approved_output_mismatch',
  adapterDisabled: 'adapter_disabled',
  forbidden: 'forbidden',
  stalePreview: 'stale_preview',
  previewMismatch: 'preview_mismatch',
  previewContentMismatch: 'preview_content_mismatch',
  manifestMismatch: 'manifest_mismatch',
  manifestInvalid: 'manifest_invalid',
  artifactMismatch: 'artifact_mismatch',
  unsafePath: 'unsafe_path',
  outputRequired: 'output_required',
  outputExists: 'output_exists',
  outputParentMissing: 'output_parent_missing',
  outputWriteFailed: 'output_write_failed',
  directoryMismatch: 'directory_mismatch',
  previewPublicationMismatch: 'preview_publication_mismatch',
  approvalRequired: 'approval_required',
  scopeRequired: 'scope_required',
  staleApproval: 'stale_preview',
  invalidPort: 'invalid_port',
  invalidArguments: 'invalid_arguments',
  invalidInputFile: 'invalid_input_file',
  invalidHostFile: 'invalid_host_file',
  unexpectedError: 'unexpected_error'
});

export const WS26_ERROR_ALLOWED_KEYS = Object.freeze(['code', 'path', 'message']);

// Exact input shapes. WS25 approved output is the only modular source accepted;
// imported ZIP remains on its separate path.
export const WS26_APPROVED_OUTPUT_POLICY = Object.freeze({
  requiresSchema: 'launch-and-own/ws25-brief-to-site-spec',
  requiresVersion: 1,
  requiresAdapter: 'native-site-spec',
  requiresApprovedScope: WS26_APPROVED_SCOPE,
  requiresSource: 'site-spec',
  requiresImportedZipSeparate: true,
  requiresSpecVersion: 2,
  requiresRegistry: 'launch-and-own/default-registry',
  importedZipConversion: 'refused',
  customRegistry: 'refused',
  contactFormModule: 'refused-by-existing-ws24-scope',
  rawSpecJson: 'accepted only through the same authenticated WS24 review and WS5/WS6 validation gates',
  aiProviderCallsInThisSlice: false
});

export const WS26_CONSENT_POLICY = Object.freeze({
  generation: 'requires an authenticated owner session, exact tenant/owner site identity and explicit WS23 opt-in config',
  inMemoryPreview: 'review() returns frozen files and manifests to the authenticated owner only',
  localPreviewDirectory: 'writes a brand-new local directory only, with exclusive create, safe relative paths and a notice that it is not approval or publication',
  approvedExport: 'only WS24 exportApproved() with exact owner decision/approval digest/report hash may invoke the sink; fresh regenerated files are checked against the exact preview and manifest first',
  publication: 'not implemented in WS26; no Worker, route, Wrangler, D1, provider or release-matrix mutation',
  callbacks: 'callback-like values inside host/output/options are refused without invocation; only the explicit export sink is invoked after every gate passes'
});

export const WS26_ALLOWED_OPTION_KEYS = Object.freeze([
  'host',
  'approvedOutput',
  'specJson',
  'preview',
  'manifest',
  'sink',
  'outputDirectory',
  'directory',
  'port',
  'brief',
  'useAi',
  'env'
]);

export const WS26_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws26-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws23-verify@1',
    'ws24-security@1',
    'ws25-approved@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  pureCoreNodeBuiltins: false,
  nodeOnlyAdapters: Object.freeze(['./exporter.js', './cli.js']),
  nodeAdapterImports: Object.freeze([
    'node:fs/promises',
    'node:path',
    'node:url',
    'node:fs'
  ]),
  networkRequiredForGeneration: false,
  providerCalls: 'none in WS26; optional AI drafting remains inside existing WS25/site/draft-site.mjs when explicitly requested by caller before WS26',
  exportWrites: 'only local preview directory writer or explicit WS24-approved sink; no publication',
  publicationActions: false,
  routesChanged: false,
  hostedChanges: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false,
  changesExistingOnePageOrZipPaths: false
});

export const WS26_CONTRACT = Object.freeze({
  schema: WS26_SCHEMA,
  version: WS26_VERSION,
  status: WS26_SCOPE.implementationStatus,
  approvedScope: WS26_APPROVED_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Deterministic generation and exact preview: existing exporter consumes approved modular output, routes/assets included, content/build hash manifest, reproducible preview bytes, no preview/publication mismatch; preserve exact consent boundary and avoid routes/hosted changes.',
  notice: WS26_NOTICE,
  scope: WS26_SCOPE,
  limits: WS26_LIMITS,
  approvedOutputPolicy: WS26_APPROVED_OUTPUT_POLICY,
  consentPolicy: WS26_CONSENT_POLICY,
  errorCodes: WS26_ERROR_CODES
});

// Proposed wiring patch for the wiring stream. WS26 edits no shared file.
export const WS26_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS26 deterministic generation slice after the existing WS25 export.',
    before: "export * from './ws25-approved/index.js';\n",
    after: "export * from './ws25-approved/index.js';\nexport * from './ws26-deterministic/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS26 export and scoped offline CLI script without adding dependencies or workspaces.',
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
      '    "./ws26": "./src/ws26-deterministic/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws25": "node ./src/ws25-approved/cli.js",',
      '    "ws26": "node ./src/ws26-deterministic/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed WS23/WS25 .js ESM allowlist with ws26-deterministic without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws26-deterministic\\/[a-z0-9-]+\\.js|\\.\\.\\/ws26-deterministic\\/[a-z0-9-]+\\.js|'
  }),
  Object.freeze({
    file: 'docs/M5_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Record the WS26 deterministic generation/exact preview entry, offline CLI usage, consent boundary and verification commands.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m5-website-wiring-check.mjs',
    action: 'create',
    what: 'Guard the WS26 export/script wiring through the existing root tests/*-check.mjs npm test glob.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws26-deterministic/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS26_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws26-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws26-deterministic/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws26-deterministic/*.test.mjs',
    'node packages/site-spec/src/ws26-deterministic/cli.js demo',
    'node packages/site-spec/src/ws26-deterministic/cli.js preview --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json --host packages/site-spec/src/ws26-deterministic/fixtures/host.json --out <new-dir>',
    'npm --prefix packages/site-spec test',
    'npm test'
  ])
});
