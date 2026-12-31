// WS25 approved offline adapter slice entry point (M5 hub #313, work thread
// #399; depends on WS24 and WS23).
//
// Pure ESM core: contract, explicit errors, brief validation/normalization and
// the manual/optional-AI brief-to-site-spec adapter. The Node-only offline CLI
// lives in ./cli.js. Consumers import this slice directly or re-export it after
// the wiring stream applies WS25_WIRING_PATCH.

export {
  WS25_SCHEMA,
  WS25_VERSION,
  WS25_ADAPTER_SCHEMA,
  WS25_ADAPTER_VERSION,
  WS25_BRIEF_SCHEMA,
  WS25_BRIEF_VERSION,
  WS25_VALIDATION_SCHEMA,
  WS25_VALIDATION_VERSION,
  WS25_RESULT_SCHEMA,
  WS25_RESULT_VERSION,
  WS25_ERROR_SCHEMA,
  WS25_ERROR_VERSION,
  WS25_CLI_SCHEMA,
  WS25_CLI_VERSION,
  WS25_NOTICE,
  WS25_APPROVED_SCOPE,
  WS25_UNSAFE_TEXT,
  WS25_SECRET_TEXT,
  WS25_SCOPE,
  WS25_LIMITS,
  WS25_REGISTRY_POLICY,
  WS25_BRIEF_ALLOWED_KEYS,
  WS25_OPTION_ALLOWED_KEYS,
  WS25_MODULE_ALLOWED_KEYS,
  WS25_LEGACY_THEME_MAP,
  WS25_SUPPORTED_LAYOUTS,
  WS25_AI_POLICY,
  WS25_ERROR_CODES,
  WS25_CONTRACT,
  WS25_DEPENDENCIES,
  WS25_WIRING_PATCH,
  WS25_CI_INTEGRATION
} from './contract.js';

export {
  makeWs25Error,
  formatWs25Errors,
  Ws25AdapterError,
  errorFromList
} from './errors.js';

export {
  validateBusinessBrief,
  resolveDefaultModules,
  normalizeBriefForAdapter,
  isApprovedRegistry
} from './brief.js';

export {
  adaptManualBriefToSiteSpec,
  adaptBriefToSiteSpec,
  describeBriefAdapterPlan
} from './adapter.js';
