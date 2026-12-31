// WS29 integration QA slice entry point (M6 hub #313).
//
// Pure ESM core: contract, claim/accessibility/link/CSS audits, preview/export
// manifest comparison and malformed-evidence negative probes. Node-only
// orchestration and CLI live in ./runner.js and ./cli.js and are intentionally
// excluded from this pure re-export.

export {
  WS29_SCHEMA,
  WS29_VERSION,
  WS29_REPORT_SCHEMA,
  WS29_REPORT_VERSION,
  WS29_GROUP_SCHEMA,
  WS29_GROUP_VERSION,
  WS29_CASE_SCHEMA,
  WS29_CASE_VERSION,
  WS29_CLI_SCHEMA,
  WS29_CLI_VERSION,
  WS29_NOTICE,
  WS29_APPROVED_SCOPE,
  WS29_SCOPE,
  WS29_GROUP_IDS,
  WS29_VERTICAL_PRESETS,
  WS29_REPEATED_PRESET,
  WS29_ROUTE_FIXTURES,
  WS29_M5_FIXTURES,
  WS29_LIMITS,
  WS29_ERROR_CODES,
  WS29_LIMITATIONS,
  WS29_DEPENDENCIES,
  WS29_CONTRACT,
  WS29_WIRING_PATCH,
  WS29_CI_INTEGRATION
} from './contract.js';

export {
  WS29_CHECK_SCHEMA,
  WS29_CHECK_VERSION,
  WS29_MANIFEST_COMPARISON_SCHEMA,
  WS29_MANIFEST_COMPARISON_VERSION,
  createCheckCollector,
  stripStyleBlocks,
  scanForUnsupportedClaims,
  auditScopedCssHtml,
  auditMarkupA11y,
  auditLinks,
  auditIndustryPreset,
  auditRouteBundle,
  auditPreviewExportIntegrity,
  auditContactClaims
} from './verify.js';

export {
  runNegativeChecks
} from './negatives.js';
