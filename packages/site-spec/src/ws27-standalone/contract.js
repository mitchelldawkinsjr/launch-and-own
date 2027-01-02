// WS27 standalone customer-owned source and static build export contract
// (M5 hub #313, work thread #401; depends on WS24 and WS26).
//
// Pure data/constants. No Node built-ins, filesystem writes, network calls,
// provider bindings or publication actions live in this file. The export
// packages the approved deterministic WS26/WS6 output into a standalone source
// archive that rebuilds independently in a clean directory, plus a static ZIP
// compatible with the existing static ZIP import/publication contracts.

export const WS27_SCHEMA = 'launch-and-own/ws27-standalone';
export const WS27_VERSION = 1;
export const WS27_MANIFEST_SCHEMA = 'launch-and-own/ws27-standalone-manifest';
export const WS27_MANIFEST_VERSION = 1;
export const WS27_SOURCE_PACKAGE_SCHEMA = 'launch-and-own/ws27-standalone-source';
export const WS27_SOURCE_PACKAGE_VERSION = 1;
export const WS27_STATIC_BUILD_SCHEMA = 'launch-and-own/ws27-standalone-static';
export const WS27_STATIC_BUILD_VERSION = 1;
export const WS27_BUILD_CONFIG_SCHEMA = 'launch-and-own/ws27-standalone-build-config';
export const WS27_BUILD_CONFIG_VERSION = 1;
export const WS27_ASSETS_MANIFEST_SCHEMA = 'launch-and-own/ws27-standalone-assets';
export const WS27_ASSETS_MANIFEST_VERSION = 1;
export const WS27_VERIFICATION_SCHEMA = 'launch-and-own/ws27-standalone-verification';
export const WS27_VERIFICATION_VERSION = 1;
export const WS27_ERROR_SCHEMA = 'launch-and-own/ws27-error';
export const WS27_ERROR_VERSION = 1;
export const WS27_CLI_SCHEMA = 'launch-and-own/ws27-cli';
export const WS27_CLI_VERSION = 1;
export const WS27_DIRECTORY_SCHEMA = 'launch-and-own/ws27-export-directory';
export const WS27_DIRECTORY_VERSION = 1;
export const WS27_CLEAN_BUILD_SCHEMA = 'launch-and-own/ws27-clean-build';
export const WS27_CLEAN_BUILD_VERSION = 1;

export const WS27_NOTICE =
  'WS27 packages the approved deterministic WS24/WS26 static output as a standalone customer-owned source archive and a self-contained static ZIP. The source includes a pinned zero-dependency lockfile, assets/license notices, README and reproducible offline build commands; it rebuilds independently in a clean directory without central services. The static ZIP uses the existing static ZIP import/staging/publication contracts and adds no new publishing stack. Export is offline and is not publication or deployment.';

export const WS27_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';
export const WS27_SOURCE_ARCHIVE_FILE = 'site-source.zip';
export const WS27_STATIC_ARCHIVE_FILE = 'site-static.zip';
export const WS27_DIRECTORY_MANIFEST_FILE = 'standalone-manifest.json';
export const WS27_DEFAULT_OUTPUT_DIR = 'dist';

export const WS27_SCOPE = Object.freeze({
  milestone: 'M5 — Launch & Own integration and standalone customer-owned export',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workThread: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/401',
  workstream: 'WS27 — standalone customer-owned source and static build export',
  approvedScope: WS27_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-standalone-export-slice',
  productionWired: false,
  productionSideEffects: false,
  routesChanged: false,
  hostedChanges: false,
  publicationImplemented: false,
  centralServicesRequired: false
});

// Limits align with the existing static ZIP contract (onboarding/website-zip.mjs).
export const WS27_LIMITS = Object.freeze({
  maxZipBytes: 6 * 1024 * 1024,
  maxStaticTotalBytes: 8 * 1024 * 1024,
  maxStaticFileBytes: 2 * 1024 * 1024,
  maxStaticFiles: 128,
  maxSourceZipBytes: 6 * 1024 * 1024,
  maxSourceTotalBytes: 4 * 1024 * 1024,
  maxSourceFileBytes: 2 * 1024 * 1024,
  maxSourceFiles: 128,
  maxEngineFileBytes: 512 * 1024,
  maxEngineTotalBytes: 2 * 1024 * 1024,
  maxManifestBytes: 256 * 1024,
  maxPathLength: 240,
  maxSpecBytes: 65536,
  maxTextScanBytes: 2 * 1024 * 1024
});

export const WS27_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  callbackNotAccepted: 'callback_not_accepted',
  hostRequired: 'host_required',
  invalidHost: 'invalid_host',
  engineSourcesRequired: 'engine_sources_required',
  invalidEngineSources: 'invalid_engine_sources',
  engineSourceMismatch: 'engine_source_mismatch',
  engineTooLarge: 'engine_source_too_large',
  unauthorizedSourcePath: 'unauthorized_source_path',
  unauthorizedAsset: 'unauthorized_asset',
  unsafePath: 'unsafe_path',
  pathTraversal: 'path_traversal',
  duplicatePath: 'duplicate_path',
  secretDetected: 'secret_detected',
  customerDataDetected: 'customer_data_detected',
  maliciousLink: 'malicious_link',
  forbiddenMarkup: 'forbidden_markup',
  outputNotAllowed: 'output_not_allowed',
  outputMismatch: 'output_mismatch',
  fileTooLarge: 'file_too_large',
  archiveTooLarge: 'archive_too_large',
  tooManyFiles: 'too_many_files',
  emptyOutput: 'empty_output',
  missingIndex: 'missing_index',
  invalidUtf8: 'invalid_utf8',
  stalePreview: 'stale_preview',
  previewMismatch: 'preview_mismatch',
  previewContentMismatch: 'preview_content_mismatch',
  manifestMismatch: 'manifest_mismatch',
  approvalRequired: 'approval_required',
  scopeRequired: 'scope_required',
  disabled: 'disabled',
  forbidden: 'forbidden',
  outputRequired: 'output_required',
  outputExists: 'output_exists',
  outputParentMissing: 'output_parent_missing',
  outputWriteFailed: 'output_write_failed',
  directoryMismatch: 'directory_mismatch',
  invalidArchive: 'invalid_archive',
  cleanBuildFailed: 'clean_build_failed',
  cleanBuildMismatch: 'clean_build_mismatch',
  invalidArguments: 'invalid_arguments',
  invalidInputFile: 'invalid_input_file',
  invalidHostFile: 'invalid_host_file',
  unexpectedError: 'unexpected_error'
});

export const WS27_ERROR_ALLOWED_KEYS = Object.freeze(['code', 'path', 'message']);

export const WS27_ALLOWED_OPTION_KEYS = Object.freeze([
  'host',
  'approvedOutput',
  'specJson',
  'preview',
  'engineSources',
  'bundle',
  'sink',
  'outputDirectory',
  'keep',
  'sourceZipBytes',
  'staticZipBytes',
  'expectedStaticFiles'
]);

// The exact reviewed engine module subset copied unmodified into every
// standalone source archive. It is the transitive relative-import closure of
// packages/site-spec/src/ws6-implement/index.mjs. Tests assert the closure
// equals this allowlist; no other repository or asset file may be bundled.
export const WS27_ENGINE_SOURCE_PATHS = Object.freeze([
  'packages/site-spec/design-system/index.mjs',
  'packages/site-spec/design-system/primitives.mjs',
  'packages/site-spec/design-system/styles.mjs',
  'packages/site-spec/design-system/system.mjs',
  'packages/site-spec/design-system/tokens.mjs',
  'packages/site-spec/src/ws5-implement/assets.mjs',
  'packages/site-spec/src/ws5-implement/errors.mjs',
  'packages/site-spec/src/ws5-implement/index.mjs',
  'packages/site-spec/src/ws5-implement/instances.mjs',
  'packages/site-spec/src/ws5-implement/registry.mjs',
  'packages/site-spec/src/ws5-implement/routes.mjs',
  'packages/site-spec/src/ws5-implement/schema.mjs',
  'packages/site-spec/src/ws5-implement/validator.mjs',
  'packages/site-spec/src/ws5-implement/version.mjs',
  'packages/site-spec/src/ws6-implement/catalog.mjs',
  'packages/site-spec/src/ws6-implement/compose.mjs',
  'packages/site-spec/src/ws6-implement/contract.mjs',
  'packages/site-spec/src/ws6-implement/dependencies.mjs',
  'packages/site-spec/src/ws6-implement/index.mjs',
  'packages/site-spec/src/ws6-implement/local-assets.mjs',
  'packages/site-spec/src/ws6-implement/metadata.mjs',
  'packages/site-spec/src/ws6-implement/renderers.mjs',
  'src/ws2-define/contract.mjs',
  'src/ws2-define/index.mjs',
  'src/ws2-define/modules.mjs',
  'src/ws2-define/presets.mjs',
  'src/ws2-define/routes-assets.mjs',
  'src/ws2-define/scoped-css.mjs',
  'src/ws2-define/sha256.mjs',
  'src/ws2-define/site-spec.mjs',
  'src/ws3-define/assets.mjs',
  'src/ws3-define/contract.mjs',
  'src/ws3-define/fixtures.mjs',
  'src/ws3-define/index.mjs',
  'src/ws3-define/manifest.mjs',
  'src/ws3-define/props.mjs',
  'src/ws3-define/render-contract.mjs',
  'src/ws3-define/review.mjs',
  'src/ws3-define/safety.mjs',
  'src/ws3-define/shell-slots.mjs'
]);

// SHA-256 of every reviewed engine module. Export and clean build refuse any
// other bytes, so a reviewed engine change must update its pin here; a test
// compares these pins with the checkout.
export const WS27_ENGINE_SOURCE_SHA256 = Object.freeze({
  'packages/site-spec/design-system/index.mjs': 'ca0af78f697cb9f501e9ad4d87133def7fe443351076200d22a0ab964985d9bd',
  'packages/site-spec/design-system/primitives.mjs': 'd8dd46245eb1aeea4aa879bb591a79c4fdb6be543ed422ed5913db4cede50bf2',
  'packages/site-spec/design-system/styles.mjs': '5c6b1c65752142fc0eacc896774d3dd70e6b04df7c3161afbf00b3eb70fdc080',
  'packages/site-spec/design-system/system.mjs': 'f44dba687ee56327ad252574e1d0be73e3d5526d431b1fa4d820e2f12c78b014',
  'packages/site-spec/design-system/tokens.mjs': '39d001511c94a41edc202d5fbf3e6fa81aad15ef6e97a1a9b312d6f6a99da394',
  'packages/site-spec/src/ws5-implement/assets.mjs': '8a45c0bba8e7c39a36666012c6285f1aceda05ab34dd10a17381f49ef71a8f0e',
  'packages/site-spec/src/ws5-implement/errors.mjs': '006aafcb33a14b74ca98bb0cb91b2a394058e5dfb1760eeb00ccf3e4721738ae',
  'packages/site-spec/src/ws5-implement/index.mjs': '364f020f7ee91da532a988ef4e4bd73d1c5f8e41eda10527404ae09b651a5425',
  'packages/site-spec/src/ws5-implement/instances.mjs': '09bea6f0f6caf5cddcb770d4ed6542fdb6a4ff3aee33fa9dc8ba9775add02648',
  'packages/site-spec/src/ws5-implement/registry.mjs': '28bcd2cbe38ad6da2de704d2e451a6eab56f63c38e646cd939e728b21328cebd',
  'packages/site-spec/src/ws5-implement/routes.mjs': 'd61479adb8b31248561ab237979ff60dbea88a0c961207c2bda403c5b4d3719c',
  'packages/site-spec/src/ws5-implement/schema.mjs': '1b9d775bbc5fe3e3b644fc1c24199260a7ba0181c8928c5c9677d331e33c0aeb',
  'packages/site-spec/src/ws5-implement/validator.mjs': '2a09a36f641c2234e0a4b10c75212dd46b99383574277998c30023e0e7543f26',
  'packages/site-spec/src/ws5-implement/version.mjs': '7cdeef3ca2beefbe29a7cfcf6779ae47509ddac1f5123aba48419d9c66151123',
  'packages/site-spec/src/ws6-implement/catalog.mjs': '78c6d7209564ab919f0c0d47621ec528c30d27308207b436c5ff728f7bdca062',
  'packages/site-spec/src/ws6-implement/compose.mjs': 'a5e61a6647baebbed435886d6ad230eb7db7a831f26cb998746638d3738a4542',
  'packages/site-spec/src/ws6-implement/contract.mjs': '416f0f56be733a83a735f2b598969c423579f5f85f7d457ec24175ff65ff01a0',
  'packages/site-spec/src/ws6-implement/dependencies.mjs': '2a88e14229a0903f598e075eae393670b859800a58f022a19f1cb83dc244f139',
  'packages/site-spec/src/ws6-implement/index.mjs': '7da35219d31a14aa1240fd508e090c9a0a4830b553ab84263951fb3ef9fc1b9a',
  'packages/site-spec/src/ws6-implement/local-assets.mjs': '07385c40e4463c0675e6c2e89a21486f484c6082c5dc4af4c7d450b67f871c34',
  'packages/site-spec/src/ws6-implement/metadata.mjs': '06bcc648930f64871226a34aaf2f0b76534767d3ed7178d66b8d24ca376caa43',
  'packages/site-spec/src/ws6-implement/renderers.mjs': '7fe07b59ad38c4500c8ba695f4fa1bb9927ca0a658932ec1b775653a1270a355',
  'src/ws2-define/contract.mjs': '731ca985d952d9fd3a256f731baae84677e572e4fa2ec3553eb81511fcf925c4',
  'src/ws2-define/index.mjs': '06031ab035bc51dc16a9db4bb769193b1b645a92c64fd81d7051b2047e84dd92',
  'src/ws2-define/modules.mjs': '25d487ec79ed93447ba42cf9fe398c7ab8365d12407bd9af2c25c007339b7376',
  'src/ws2-define/presets.mjs': '80be48dc3ff08b9fa54aea26a6a3e59d7d72a6a4fc12ca21c6cd3e1db91d4c1f',
  'src/ws2-define/routes-assets.mjs': '08410a9a8f425b18c5f7684885601a1a81401a2469b4a6508735db2d319e2c09',
  'src/ws2-define/scoped-css.mjs': 'd02ae7180c9bc6a153bcb36eeddfb349c33cc5990e831a03dfc8ea6e6d78228b',
  'src/ws2-define/sha256.mjs': 'e08d0630ca8112b26d7f938f5d38cb991007ddc2d757be99fae72fa656efa40f',
  'src/ws2-define/site-spec.mjs': '5c0803ab57e4f95057cc973cab8111f1c4bf4f021513ecb5315b520c595651d8',
  'src/ws3-define/assets.mjs': 'a119e90f22958eec36dfaaf79345865e580781b08fdde4e814c5b0368ba779cb',
  'src/ws3-define/contract.mjs': '2186b159d8c9695fa1b10d419b395b29fc78ad58bcb0568f1402399efe81fc07',
  'src/ws3-define/fixtures.mjs': '3ac753c6fdb3876d95d3c538669d538e5e9e150a1d2bb5bf0d6582b0822373cd',
  'src/ws3-define/index.mjs': '28f9e2aeecbb10b2e93d782ce4900f2248c033ca7aaf35450d8b2e493a92277d',
  'src/ws3-define/manifest.mjs': 'a364c2ae8538083975f244b0197c7fba5d42f613e9e78d108a5315df4180fa2b',
  'src/ws3-define/props.mjs': '668cb412d8bcbed600e37ce9d8cf95d215ff96e5eb490386e60fa87e28d748f9',
  'src/ws3-define/render-contract.mjs': 'b47b3a1d6438ac79d6a2efc795ae8b901b10d96485d923c144743edd0cd48a50',
  'src/ws3-define/review.mjs': '6dd94f86cbafeced00736dc74b3e7af6b288446f241c41ba83e573f8d88ff7f4',
  'src/ws3-define/safety.mjs': '900210eb4c4551c9b3873fbf6a7d6fb8f890d000dbdb1704086e7d8e6d584e05',
  'src/ws3-define/shell-slots.mjs': '3cff467caa6caa8b0aaf677055ecb5ec24430f6a8ece37a9a7421e1a7114cb1f'
});

export const WS27_SOURCE_FIXED_FILES = Object.freeze([
  'README.md',
  'package.json',
  'package-lock.json',
  'site-spec.json',
  'build-config.json',
  'build.mjs',
  'assets/README.md',
  'assets/manifest.json',
  'licenses/README.md',
  'licenses/NOTICE.md',
  'licenses/THIRD_PARTY.md',
  'licenses/SOURCE_MODULES.md'
]);

export const WS27_SOURCE_PATHS = Object.freeze([
  ...WS27_SOURCE_FIXED_FILES,
  ...WS27_ENGINE_SOURCE_PATHS
]);

export const WS27_SOURCE_ROLE_BY_FILE = Object.freeze({
  'README.md': 'documentation',
  'package.json': 'lockfile',
  'package-lock.json': 'lockfile',
  'site-spec.json': 'site-source',
  'build-config.json': 'build-config',
  'build.mjs': 'build-script',
  'assets/README.md': 'assets',
  'assets/manifest.json': 'assets',
  'licenses/README.md': 'license',
  'licenses/NOTICE.md': 'license',
  'licenses/THIRD_PARTY.md': 'license',
  'licenses/SOURCE_MODULES.md': 'license',
  'packages/site-spec/design-system/index.mjs': 'engine',
  'packages/site-spec/design-system/primitives.mjs': 'engine',
  'packages/site-spec/design-system/styles.mjs': 'engine',
  'packages/site-spec/design-system/system.mjs': 'engine',
  'packages/site-spec/design-system/tokens.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/assets.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/errors.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/index.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/instances.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/registry.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/routes.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/schema.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/validator.mjs': 'engine',
  'packages/site-spec/src/ws5-implement/version.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/catalog.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/compose.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/contract.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/dependencies.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/index.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/local-assets.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/metadata.mjs': 'engine',
  'packages/site-spec/src/ws6-implement/renderers.mjs': 'engine',
  'src/ws2-define/contract.mjs': 'engine',
  'src/ws2-define/index.mjs': 'engine',
  'src/ws2-define/modules.mjs': 'engine',
  'src/ws2-define/presets.mjs': 'engine',
  'src/ws2-define/routes-assets.mjs': 'engine',
  'src/ws2-define/scoped-css.mjs': 'engine',
  'src/ws2-define/sha256.mjs': 'engine',
  'src/ws2-define/site-spec.mjs': 'engine',
  'src/ws3-define/assets.mjs': 'engine',
  'src/ws3-define/contract.mjs': 'engine',
  'src/ws3-define/fixtures.mjs': 'engine',
  'src/ws3-define/index.mjs': 'engine',
  'src/ws3-define/manifest.mjs': 'engine',
  'src/ws3-define/props.mjs': 'engine',
  'src/ws3-define/render-contract.mjs': 'engine',
  'src/ws3-define/review.mjs': 'engine',
  'src/ws3-define/safety.mjs': 'engine',
  'src/ws3-define/shell-slots.mjs': 'engine'
});

// Static artifact output allowlist: exact files emitted by the approved WS6
// composition under the WS24 static-only scope (HTML pages plus optional
// txt/xml SEO files). No scripts, binary media, fonts, JSON bundles or archive
// members are allowed in the static artifact.
export const WS27_STATIC_OUTPUT_EXTENSIONS = Object.freeze(['html', 'xml', 'txt', 'css']);

export const WS27_STATIC_OUTPUT_POLICY = Object.freeze({
  allowlistSource: 'exact WS26 preview manifest localPath entries',
  allowedExtensions: WS27_STATIC_OUTPUT_EXTENSIONS,
  requiredEntry: 'index.html',
  unauthorizedAssets: 'refused (no external, file, binary, script or unreviewed assets)',
  pathTraversal: 'refused before archive creation and by the existing extractWebsiteZip reader',
  archiveFormat: 'deterministic ZIP method 0 (store), UTF-8 names, fixed timestamps',
  existingZipContract: 'onboarding/website-zip.mjs extractWebsiteZip',
  existingStagingContract: 'onboarding/zip-artifacts.mjs stageZip {path, bytes}',
  existingPublicationContract: 'pipeline/publish-site-files.mjs public/<path> content entries',
  newPublicationCode: false
});

export const WS27_CONSENT_POLICY = Object.freeze({
  generation: 'requires the existing authenticated WS24/WS26 owner session, exact tenant/owner site identity and explicit WS23 opt-in configuration',
  previewBinding: 'optional supplied preview is verified by WS26 verifyExactPreview against fresh deterministic output; stale or substituted previews are refused',
  offlineExport: 'creates in-memory archives and optional brand-new local export directory only; records approvalRecorded:false and publication:false',
  approvedExport: 'exportApprovedStandalone delegates to WS26 exportApprovedModular; only an exact WS24 owner decision, approval digest and trusted report hash can invoke the sink',
  publication: 'not implemented in WS27; static files retain existing static ZIP/staging/publication contracts and no provider or network call is made',
  callbacks: 'callback-like values in host/output/preview/engine sources/options are refused without invocation; only the explicit approved export sink is called after every gate passes'
});

export const WS27_REPRODUCIBLE_COMMANDS = Object.freeze([
  'npm ci --offline --ignore-scripts',
  'npm run build',
  'npm run verify',
  'node build.mjs --out <new-directory>',
  'node build.mjs --check'
]);

export const WS27_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws27-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws23-verify@1',
    'ws24-security@1',
    'ws25-approved@1',
    'ws26-deterministic@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  packageDependenciesInStandaloneSource: Object.freeze([]),
  standaloneNodeEngine: '>=22.5.0',
  buildStep: 'standalone source archive has node build.mjs; no repository build step or install step required',
  pureCoreNodeBuiltins: false,
  nodeOnlyAdapters: Object.freeze(['./archive.js', './repository.js', './exporter.js', './cli.js']),
  networkRequiredForBuild: false,
  centralServicesRequiredForBuild: false,
  providerCalls: 'none',
  exportWrites: 'in-memory archives by default; optional brand-new local directory via Node exporter; approved export via explicit WS26/WS24 sink only',
  publicationActions: false,
  routesChanged: false,
  hostedChanges: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false,
  changesExistingOnePageOrZipPaths: false
});

export const WS27_CONTRACT = Object.freeze({
  schema: WS27_SCHEMA,
  version: WS27_VERSION,
  status: WS27_SCOPE.implementationStatus,
  approvedScope: WS27_APPROVED_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Standalone customer-owned source + static build export: pinned lockfile, source/assets/licenses/README and reproducible commands, self-contained static artifact; build independently in a clean temp environment without central services. Output file allowlist, reject path traversal, malicious links/oversized archives, secrets, customer data and unauthorized assets. Integrate using existing static ZIP/publication contracts, not new publish code.',
  notice: WS27_NOTICE,
  scope: WS27_SCOPE,
  limits: WS27_LIMITS,
  staticOutputPolicy: WS27_STATIC_OUTPUT_POLICY,
  consentPolicy: WS27_CONSENT_POLICY,
  reproducibleCommands: WS27_REPRODUCIBLE_COMMANDS,
  errorCodes: WS27_ERROR_CODES
});

// Proposed wiring patch for the wiring stream. WS27 edits no shared file.
export const WS27_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS27 standalone export slice after the existing WS26 export.',
    before: "export * from './ws26-deterministic/index.js';\n",
    after: "export * from './ws26-deterministic/index.js';\nexport * from './ws27-standalone/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS27 export and scoped offline CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws26": "./src/ws26-deterministic/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws26": "node ./src/ws26-deterministic/cli.js"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws26": "./src/ws26-deterministic/index.js",',
      '    "./ws27": "./src/ws27-standalone/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws26": "node ./src/ws26-deterministic/cli.js",',
      '    "ws27": "node ./src/ws27-standalone/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed WS23/WS25/WS26 .js ESM allowlist with ws27-standalone without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws27-standalone\\/[a-z0-9-]+\\.js|\\.\\.\\/ws27-standalone\\/[a-z0-9-]+\\.js|'
  }),
  Object.freeze({
    file: 'docs/M5_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Record the WS27 standalone source/static export entry, offline CLI usage, allowlist/rejection policy and verification commands.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m5-website-wiring-check.mjs',
    action: 'create',
    what: 'Guard the WS27 export/script wiring through the existing root tests/*-check.mjs npm test glob.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws27-standalone/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS27_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws27-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws27-standalone/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws27-standalone/*.test.mjs',
    'node packages/site-spec/src/ws27-standalone/cli.js demo',
    'node packages/site-spec/src/ws27-standalone/cli.js export --brief packages/site-spec/src/ws25-approved/fixtures/sample-brief.json --host packages/site-spec/src/ws27-standalone/fixtures/host.json --out <new-dir>',
    'node packages/site-spec/src/ws27-standalone/cli.js clean-build --dir <new-dir>',
    'npm --prefix packages/site-spec test',
    'npm test'
  ])
});
