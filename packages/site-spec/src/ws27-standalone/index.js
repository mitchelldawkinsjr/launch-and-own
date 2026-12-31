// WS27 standalone customer-owned source + static build export slice entry point
// (M5 hub #313, work thread #401; depends on WS24 and WS26).
//
// Pure ESM core: contract, explicit errors, allowlist/scanner validation,
// deterministic ZIP writer/reader and standalone export/verification/approved
// export functions. Node-only repository adapter, local writer, clean-build
// verifier and CLI live in ./repository.js, ./exporter.js and ./cli.js.

export {
  WS27_SCHEMA,
  WS27_VERSION,
  WS27_MANIFEST_SCHEMA,
  WS27_MANIFEST_VERSION,
  WS27_SOURCE_PACKAGE_SCHEMA,
  WS27_SOURCE_PACKAGE_VERSION,
  WS27_STATIC_BUILD_SCHEMA,
  WS27_STATIC_BUILD_VERSION,
  WS27_BUILD_CONFIG_SCHEMA,
  WS27_BUILD_CONFIG_VERSION,
  WS27_ASSETS_MANIFEST_SCHEMA,
  WS27_ASSETS_MANIFEST_VERSION,
  WS27_VERIFICATION_SCHEMA,
  WS27_VERIFICATION_VERSION,
  WS27_ERROR_SCHEMA,
  WS27_ERROR_VERSION,
  WS27_CLI_SCHEMA,
  WS27_CLI_VERSION,
  WS27_DIRECTORY_SCHEMA,
  WS27_DIRECTORY_VERSION,
  WS27_CLEAN_BUILD_SCHEMA,
  WS27_CLEAN_BUILD_VERSION,
  WS27_NOTICE,
  WS27_APPROVED_SCOPE,
  WS27_SOURCE_ARCHIVE_FILE,
  WS27_STATIC_ARCHIVE_FILE,
  WS27_DIRECTORY_MANIFEST_FILE,
  WS27_DEFAULT_OUTPUT_DIR,
  WS27_SCOPE,
  WS27_LIMITS,
  WS27_ERROR_CODES,
  WS27_ERROR_ALLOWED_KEYS,
  WS27_ALLOWED_OPTION_KEYS,
  WS27_ENGINE_SOURCE_PATHS,
  WS27_SOURCE_FIXED_FILES,
  WS27_ENGINE_SOURCE_SHA256,
  WS27_SOURCE_PATHS,
  WS27_SOURCE_ROLE_BY_FILE,
  WS27_STATIC_OUTPUT_EXTENSIONS,
  WS27_STATIC_OUTPUT_POLICY,
  WS27_CONSENT_POLICY,
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_DEPENDENCIES,
  WS27_CONTRACT,
  WS27_WIRING_PATCH,
  WS27_CI_INTEGRATION
} from './contract.js';

export {
  makeWs27Error,
  formatWs27Errors,
  Ws27Error,
  errorFromList,
  wrapUnexpectedError
} from './errors.js';

export {
  pathSafetyError,
  scanStandaloneContent,
  validateStandaloneOutputFiles,
  validateStandaloneSourceFiles,
  assertValidOutputFiles,
  assertValidSourceFiles
} from './validate.js';

export {
  crc32Bytes,
  assertZipPath,
  writeStoreZip,
  readStoreZip
} from './zip.js';

export {
  createStandaloneExport,
  verifyStandaloneExport,
  exportApprovedStandalone,
  toStaticZipImportFiles,
  toPublicationFiles,
  standaloneValidationSummary,
  WS27_STANDALONE_DEPENDENCIES,
  WS27_STANDALONE_SCOPE
} from './standalone.js';
