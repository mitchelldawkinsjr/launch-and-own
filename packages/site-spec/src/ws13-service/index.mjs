// WS13 service and story variants entry point (M3 hub #313, work thread #357).
//
// Implements about.editorial, services.image-grid, services.list,
// features.card-grid and features.alternating with typed descriptors,
// spec-bound/module-props validation, accessible renderers, token-only scoped
// styles and an offline deterministic composition adapter. Pure ESM core;
// Node adapters are ./cli.mjs and ./demo.mjs.

export {
  WS13_SCHEMA,
  WS13_VERSION,
  WS13_MODULE_VARIANTS_SCHEMA,
  WS13_MODULE_VARIANTS_VERSION,
  WS13_MODULE_FIXTURES_SCHEMA,
  WS13_MODULE_FIXTURES_VERSION,
  WS13_COMPOSITION_SCHEMA,
  WS13_COMPOSITION_VERSION,
  WS13_RENDER_RESULT_SCHEMA,
  WS13_RENDER_RESULT_VERSION,
  WS13_EXPORT_MANIFEST_SCHEMA,
  WS13_EXPORT_MANIFEST_VERSION,
  WS13_CATALOG_SCHEMA,
  WS13_CATALOG_VERSION,
  WS13_CLI_SCHEMA,
  WS13_CLI_VERSION,
  WS13_DEMO_SCHEMA,
  WS13_DEMO_VERSION,
  WS13_DEPENDENCY_PLAN_SCHEMA,
  WS13_DEPENDENCY_PLAN_VERSION,
  WS13_EXPORT_NOTICE,
  WS13_MODULE_IDS,
  WS13_PROPS_MODES,
  WS13_VARIANT_NOTES,
  WS13_ACCESSIBILITY_CONTRACT,
  WS13_STYLE_CONTRACT,
  WS13_CONTRACT,
  WS13_DEPENDENCIES,
  WS13_WIRING_PATCH,
  WS13_CLI_WIRING_PATCH,
  WS13_CI_INTEGRATION,
  isWs13ModuleId
} from './contract.mjs';

export {
  WS13_REGISTRY_ID,
  WS13_FIELD_SCHEMAS,
  WS13_MODULE_DESCRIPTORS,
  WS13_MODULE_REGISTRY,
  WS13_REGISTRY,
  WS5_COMPAT_REGISTRY,
  WS13_REGISTRY_DESCRIPTOR,
  getWs13Descriptor,
  getWs13PropsMode,
  validateWs13ModuleProps,
  buildWs13VariantCatalog,
  ws13RegistrySummary
} from './descriptors.mjs';

export {
  WS13_VALIDATION_SCHEMA,
  WS13_VALIDATION_VERSION,
  WS13_VALIDATOR_CONTRACT,
  validateWs13Spec,
  validateDesignSpec,
  validateWs13ModuleFixtures,
  fixtureCaseCounts
} from './validation.mjs';

export {
  WS13_MODULE_RENDERERS,
  WS13_RENDERER_IDS,
  WS13_DEFAULT_RENDERERS,
  WS13_DEFAULT_RENDERER_IDS,
  renderAboutEditorial,
  renderServicesImageGrid,
  renderServicesList,
  renderFeaturesCardGrid,
  renderFeaturesAlternating,
  resolveRendererRegistry
} from './renderers.mjs';

export {
  WS13_BREAKPOINTS,
  WS13_VARIANT_STYLE_MARKERS,
  normalizeWs13StyleVariantIds,
  buildWs13SupplementalCss,
  buildWs13VariantCss,
  validateWs13VariantCss,
  describeWs13Styles
} from './styles.mjs';

export {
  WS13_COMPOSITION_ERROR_SCHEMA,
  WS13_COMPOSITION_ERROR_VERSION,
  WS13_COMPOSITION_VALIDATION_SCHEMA,
  WS13_COMPOSITION_VALIDATION_VERSION,
  WS13_BUNDLE_SCHEMA,
  WS13_BUNDLE_VERSION,
  Ws13CompositionError,
  validateWs13ForComposition,
  validateWs13Composition,
  buildWs13Provenance,
  buildWs13ExportManifest,
  validateWs13ExportManifest,
  validateWs13RenderResult,
  composeWs13Site,
  formatWs13CompositionErrors,
  wrapWs13CompositionError
} from './compose.mjs';

export { buildWs13Catalog } from './catalog.mjs';
