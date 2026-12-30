// WS9 composition slice entry point (M2 hub #313, work thread #335, depends on
// WS7 and WS8). Pure ESM core; Node-only adapters are ./cli.mjs, ./demo.mjs and
// ./browser-evidence.mjs.

export {
  WS9_SCHEMA,
  WS9_VERSION,
  WS9_VALIDATION_SCHEMA,
  WS9_VALIDATION_VERSION,
  WS9_COMPOSITION_SCHEMA,
  WS9_COMPOSITION_VERSION,
  WS9_RENDER_RESULT_SCHEMA,
  WS9_RENDER_RESULT_VERSION,
  WS9_EXPORT_MANIFEST_SCHEMA,
  WS9_EXPORT_MANIFEST_VERSION,
  WS9_CATALOG_SCHEMA,
  WS9_CATALOG_VERSION,
  WS9_MODULE_EXAMPLES_SCHEMA,
  WS9_MODULE_EXAMPLES_VERSION,
  WS9_MODULE_VARIANTS_SCHEMA,
  WS9_MODULE_VARIANTS_VERSION,
  WS9_CLI_SCHEMA,
  WS9_CLI_VERSION,
  WS9_EXPORT_NOTICE,
  WS9_PREVIEW_NOTICE,
  WS9_BUILD_NOTICE,
  WS9_SUPPORTED_MODULE_IDS,
  WS9_SUPPORTED_MODULE_SET,
  WS9_LIMITS,
  WS9_VIEWPORTS,
  WS9_BREAKPOINTS,
  WS9_COMPOSITION_RULES,
  WS9_ACCESSIBILITY_CONTRACT,
  WS9_PROOF_POLICY,
  WS9_CONTRACT,
  WS9_DEPENDENCIES,
  WS9_WIRING_PATCH,
  WS9_CI_INTEGRATION
} from './contract.mjs';

export {
  WS9_REGISTRY_ID,
  WS9_MODULE_DESCRIPTORS,
  WS9_MODULE_REGISTRY,
  WS9_REGISTRY,
  WS9_LIBRARY_BY_ID,
  isWs9SupportedModuleId,
  getWs9Descriptor,
  buildWs9VariantCatalog,
  ws9RegistrySummary
} from './descriptors.mjs';

export {
  WS9_RENDERERS,
  WS9_RENDERER_IDS,
  resolveWs9Renderers
} from './renderers.mjs';

export {
  buildModuleExamples,
  validateWs9ModuleExamples
} from './module-examples.mjs';

export {
  WS9_EMAIL_PATTERN,
  buildWs9CompositionSummary,
  validateWs9Spec,
  validateDesignSpec,
  validateSpec
} from './validation.mjs';

export {
  WS9_COMPOSITION_ERROR_SCHEMA,
  WS9_COMPOSITION_ERROR_VERSION,
  WS9_COMPOSITION_VALIDATION_SCHEMA,
  WS9_COMPOSITION_VALIDATION_VERSION,
  WS9_BUNDLE_SCHEMA,
  WS9_BUNDLE_VERSION,
  Ws9CompositionError,
  validateWs9ForComposition,
  validateWs9Composition,
  buildWs9Provenance,
  buildWs9ExportManifest,
  validateWs9ExportManifest,
  validateWs9RenderResult,
  composeWs9Site,
  formatWs9CompositionErrors,
  wrapWs9CompositionError
} from './compose.mjs';

export { buildWs9Catalog } from './catalog.mjs';
