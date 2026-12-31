// WS18 industry presets slice entry point (M4 hub #313).
//
// Four editable industry demo specs (nonprofit, home services,
// wellness/creator, professional services) composed from the same reconciled
// WS17 35-variant catalog and frozen WS4 brand tokens. Pure ESM core; Node-only
// adapters are ./cli.mjs and ./demo.mjs.

export {
  WS18_SCHEMA,
  WS18_VERSION,
  WS18_VALIDATION_SCHEMA,
  WS18_VALIDATION_VERSION,
  WS18_COMPOSITION_SCHEMA,
  WS18_COMPOSITION_VERSION,
  WS18_RENDER_RESULT_SCHEMA,
  WS18_RENDER_RESULT_VERSION,
  WS18_CATALOG_SCHEMA,
  WS18_CATALOG_VERSION,
  WS18_CLI_SCHEMA,
  WS18_CLI_VERSION,
  WS18_DEMO_SCHEMA,
  WS18_DEMO_VERSION,
  WS18_EXPORT_NOTICE,
  WS18_INDUSTRY_IDS,
  WS18_INDUSTRY_PRESET_SET,
  WS18_INDUSTRY_PRESETS,
  WS18_PRESET_BY_ID,
  WS18_VIEWPORTS,
  WS18_BREAKPOINTS,
  WS18_LIMITS,
  WS18_ACCESSIBILITY_CONTRACT,
  WS18_ASSET_POLICY,
  WS18_DEMO_DATA_POLICY,
  WS18_COMPOSITION_RULES,
  WS18_CONTRACT,
  WS18_DEPENDENCIES,
  WS18_WIRING_PATCH,
  WS18_CI_INTEGRATION
} from './contract.mjs';

export {
  WS18_RENDERERS,
  WS18_RENDERER_IDS,
  resolveWs18Renderers
} from './renderers.mjs';

export {
  WS18_EMAIL_PATTERN,
  buildWs18CompositionSummary,
  validateWs18Spec,
  validateWs18ForComposition,
  validateWs18Composition,
  validateDesignSpec,
  validateSpec
} from './validation.mjs';

export {
  WS18_COMPOSITION_ERROR_SCHEMA,
  WS18_COMPOSITION_ERROR_VERSION,
  Ws18CompositionError,
  buildWs18Provenance,
  buildWs18ExportManifest,
  validateWs18ExportManifest,
  validateWs18RenderResult,
  composeWs18Site,
  formatWs18CompositionErrors,
  wrapWs18CompositionError
} from './compose.mjs';

export {
  buildWs18Catalog
} from './catalog.mjs';
