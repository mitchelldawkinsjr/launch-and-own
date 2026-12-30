// WS15 conversion variants entry point (M3 hub #313, work thread #359).
//
// Implements testimonials.carousel, cta.split, pricing.plan-grid and
// contact.split-form with validated fixtures, keyboard-accessible controls, no
// forced motion, validated pricing/terms display and approved-adapter-only
// contact submission. Pure ESM core; Node adapters are ./cli.mjs and ./demo.mjs.
// Consumers (WS17 and the wiring stream) import this slice directly or
// re-export it once wired.

export {
  WS15_SCHEMA,
  WS15_VERSION,
  WS15_MODULE_VARIANTS_SCHEMA,
  WS15_MODULE_VARIANTS_VERSION,
  WS15_MODULE_FIXTURES_SCHEMA,
  WS15_MODULE_FIXTURES_VERSION,
  WS15_COMPOSITION_SCHEMA,
  WS15_COMPOSITION_VERSION,
  WS15_RENDER_RESULT_SCHEMA,
  WS15_RENDER_RESULT_VERSION,
  WS15_EXPORT_MANIFEST_SCHEMA,
  WS15_EXPORT_MANIFEST_VERSION,
  WS15_CATALOG_SCHEMA,
  WS15_CATALOG_VERSION,
  WS15_CLI_SCHEMA,
  WS15_CLI_VERSION,
  WS15_DEPENDENCY_PLAN_SCHEMA,
  WS15_DEPENDENCY_PLAN_VERSION,
  WS15_EXPORT_NOTICE,
  WS15_MODULE_IDS,
  WS15_VARIANT_NOTES,
  WS15_CONTACT_ADAPTER_POLICY,
  WS15_ACCESSIBILITY_CONTRACT,
  WS15_CONTRACT,
  WS15_DEPENDENCIES,
  WS15_WIRING_PATCH,
  WS15_CI_INTEGRATION
} from './contract.mjs';

export {
  WS15_REGISTRY_ID,
  WS15_FIELD_SCHEMAS,
  WS15_MODULE_DESCRIPTORS,
  WS15_MODULE_REGISTRY,
  WS15_REGISTRY,
  WS5_COMPAT_REGISTRY,
  WS15_REGISTRY_DESCRIPTOR,
  getWs15Descriptor,
  isWs15ModuleId,
  validateWs15ModuleProps,
  buildWs15VariantCatalog,
  ws15RegistrySummary
} from './descriptors.mjs';

export {
  WS15_VALIDATION_SCHEMA,
  WS15_VALIDATION_VERSION,
  WS15_VALIDATOR_CONTRACT,
  validateWs15Spec,
  validateDesignSpec,
  validateWs15ModuleFixtures,
  fixtureCaseCounts
} from './validation.mjs';

export {
  WS15_MODULE_RENDERERS,
  WS15_RENDERER_IDS,
  WS15_DEFAULT_RENDERERS,
  WS15_DEFAULT_RENDERER_IDS,
  renderTestimonialsCarousel,
  renderCtaSplit,
  renderPricingPlanGrid,
  renderContactSplitForm,
  resolveRendererRegistry
} from './renderers.mjs';

export {
  WS15_BREAKPOINTS,
  buildWs15SupplementalCss,
  buildWs15Css,
  validateWs15Css
} from './styles.mjs';

export {
  WS15_COMPOSITION_ERROR_SCHEMA,
  WS15_COMPOSITION_ERROR_VERSION,
  WS15_COMPOSITION_VALIDATION_SCHEMA,
  WS15_COMPOSITION_VALIDATION_VERSION,
  WS15_BUNDLE_SCHEMA,
  WS15_BUNDLE_VERSION,
  Ws15CompositionError,
  validateWs15ForComposition,
  validateWs15Composition,
  buildWs15Provenance,
  buildWs15ExportManifest,
  validateWs15ExportManifest,
  validateWs15RenderResult,
  composeWs15Site,
  formatWs15CompositionErrors,
  wrapWs15CompositionError
} from './compose.mjs';

export { buildWs15Catalog } from './catalog.mjs';
