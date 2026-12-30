// WS8 content variants entry point (M2 hub #313, work thread #334).
//
// Implements cta.banner, faq.accordion, testimonials.quote-grid, gallery.grid
// and contact.contact-details with validated fixtures, accessible controls and
// an offline deterministic composition adapter. Pure ESM core; Node adapters
// are ./cli.mjs and ./demo.mjs. Consumers (WS9 and the wiring stream) import
// this slice directly or re-export it once wired.

export {
  WS8_SCHEMA,
  WS8_VERSION,
  WS8_MODULE_VARIANTS_SCHEMA,
  WS8_MODULE_VARIANTS_VERSION,
  WS8_MODULE_FIXTURES_SCHEMA,
  WS8_MODULE_FIXTURES_VERSION,
  WS8_COMPOSITION_SCHEMA,
  WS8_COMPOSITION_VERSION,
  WS8_RENDER_RESULT_SCHEMA,
  WS8_RENDER_RESULT_VERSION,
  WS8_EXPORT_MANIFEST_SCHEMA,
  WS8_EXPORT_MANIFEST_VERSION,
  WS8_CATALOG_SCHEMA,
  WS8_CATALOG_VERSION,
  WS8_CLI_SCHEMA,
  WS8_CLI_VERSION,
  WS8_DEPENDENCY_PLAN_SCHEMA,
  WS8_DEPENDENCY_PLAN_VERSION,
  WS8_EXPORT_NOTICE,
  WS8_MODULE_IDS,
  WS8_VARIANT_NOTES,
  WS8_ACCESSIBILITY_CONTRACT,
  WS8_CONTRACT,
  WS8_DEPENDENCIES,
  WS8_WIRING_PATCH,
  WS8_CI_INTEGRATION
} from './contract.mjs';

export {
  WS8_REGISTRY_ID,
  WS8_FIELD_SCHEMAS,
  WS8_MODULE_DESCRIPTORS,
  WS8_MODULE_REGISTRY,
  WS8_REGISTRY,
  WS5_COMPAT_REGISTRY,
  WS8_REGISTRY_DESCRIPTOR,
  getWs8Descriptor,
  isWs8ModuleId,
  validateWs8ModuleProps,
  buildWs8VariantCatalog,
  ws8RegistrySummary
} from './descriptors.mjs';

export {
  WS8_VALIDATION_SCHEMA,
  WS8_VALIDATION_VERSION,
  WS8_VALIDATOR_CONTRACT,
  validateWs8Spec,
  validateDesignSpec,
  validateWs8ModuleFixtures,
  fixtureCaseCounts
} from './validation.mjs';

export {
  WS8_MODULE_RENDERERS,
  WS8_RENDERER_IDS,
  WS8_DEFAULT_RENDERERS,
  WS8_DEFAULT_RENDERER_IDS,
  renderCtaBanner,
  renderFaqAccordion,
  renderTestimonialsQuoteGrid,
  renderGalleryGrid,
  renderContactDetails,
  resolveRendererRegistry
} from './renderers.mjs';

export {
  WS8_COMPOSITION_ERROR_SCHEMA,
  WS8_COMPOSITION_ERROR_VERSION,
  WS8_COMPOSITION_VALIDATION_SCHEMA,
  WS8_COMPOSITION_VALIDATION_VERSION,
  WS8_BUNDLE_SCHEMA,
  WS8_BUNDLE_VERSION,
  Ws8CompositionError,
  validateWs8ForComposition,
  validateWs8Composition,
  buildWs8Provenance,
  buildWs8ExportManifest,
  validateWs8ExportManifest,
  validateWs8RenderResult,
  composeWs8Site,
  formatWs8CompositionErrors,
  wrapWs8CompositionError
} from './compose.mjs';

export { buildWs8Catalog } from './catalog.mjs';
