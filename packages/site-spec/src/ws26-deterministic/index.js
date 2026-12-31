// WS26 deterministic generation and exact preview slice entry point (M5 hub
// #313, work thread #400; depends on WS23/WS24/WS25).
//
// Pure ESM core: contract, explicit errors, deterministic manifest helpers and
// approved-output generation/verification/export gating. The Node-only local
// preview writer/server and CLI live in ./exporter.js and ./cli.js.

export {
  WS26_SCHEMA,
  WS26_VERSION,
  WS26_BUILD_MANIFEST_SCHEMA,
  WS26_BUILD_MANIFEST_VERSION,
  WS26_PREVIEW_SCHEMA,
  WS26_PREVIEW_VERSION,
  WS26_VERIFICATION_SCHEMA,
  WS26_VERIFICATION_VERSION,
  WS26_ERROR_SCHEMA,
  WS26_ERROR_VERSION,
  WS26_CLI_SCHEMA,
  WS26_CLI_VERSION,
  WS26_ROUTE_MANIFEST_SCHEMA,
  WS26_ROUTE_MANIFEST_VERSION,
  WS26_ASSET_MANIFEST_SCHEMA,
  WS26_ASSET_MANIFEST_VERSION,
  WS26_BUILD_HASH_SCHEMA,
  WS26_BUILD_HASH_VERSION,
  WS26_DIRECTORY_VERIFICATION_SCHEMA,
  WS26_DIRECTORY_VERIFICATION_VERSION,
  WS26_NOTICE,
  WS26_LOCAL_PREVIEW_NOTICE,
  WS26_APPROVED_SCOPE,
  WS26_PREVIEW_MANIFEST_FILE,
  WS26_SCOPE,
  WS26_LIMITS,
  WS26_ERROR_CODES,
  WS26_ERROR_ALLOWED_KEYS,
  WS26_APPROVED_OUTPUT_POLICY,
  WS26_CONSENT_POLICY,
  WS26_ALLOWED_OPTION_KEYS,
  WS26_DEPENDENCIES,
  WS26_CONTRACT,
  WS26_WIRING_PATCH,
  WS26_CI_INTEGRATION
} from './contract.js';

export {
  makeWs26Error,
  formatWs26Errors,
  Ws26Error,
  errorFromList,
  wrapUnexpectedError
} from './errors.js';

export {
  isSha256Hex,
  sha256Text,
  fileManifest,
  contentDigest,
  computeBuildHash,
  buildExactBuildManifest,
  manifestJsonBytes,
  manifestDigest
} from './manifest.js';

export {
  normalizeApprovedModularOutput,
  generateExactPreview,
  generateBriefExactPreview,
  verifyExactPreview,
  exportApprovedModular,
  prepareExactPreview,
  verifyModularPreview,
  exportApprovedModularOutput
} from './generate.js';
