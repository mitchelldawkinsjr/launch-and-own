// WS16 people/editorial variants entry point (M3 hub #313, work thread #360).
//
// Implements team.people-grid, team.featured-person, blog.article-grid,
// blog.article-list and page-introduction.breadcrumb-banner with validated
// fixtures, typed collections/link semantics, media attribution/rights,
// extra scoped styles, accessible renderers and an offline deterministic
// composition adapter. Pure ESM core; Node adapters are ./cli.mjs and
// ./demo.mjs.

export {
  WS16_SCHEMA,
  WS16_VERSION,
  WS16_MODULE_VARIANTS_SCHEMA,
  WS16_MODULE_VARIANTS_VERSION,
  WS16_MODULE_FIXTURES_SCHEMA,
  WS16_MODULE_FIXTURES_VERSION,
  WS16_COMPOSITION_SCHEMA,
  WS16_COMPOSITION_VERSION,
  WS16_RENDER_RESULT_SCHEMA,
  WS16_RENDER_RESULT_VERSION,
  WS16_EXPORT_MANIFEST_SCHEMA,
  WS16_EXPORT_MANIFEST_VERSION,
  WS16_CATALOG_SCHEMA,
  WS16_CATALOG_VERSION,
  WS16_CLI_SCHEMA,
  WS16_CLI_VERSION,
  WS16_DEPENDENCY_PLAN_SCHEMA,
  WS16_DEPENDENCY_PLAN_VERSION,
  WS16_EXPORT_NOTICE,
  WS16_MODULE_IDS,
  WS16_MEDIA_RIGHTS_VALUES,
  WS16_VARIANT_NOTES,
  WS16_ACCESSIBILITY_CONTRACT,
  WS16_CONTRACT,
  WS16_DEPENDENCIES,
  WS16_WIRING_PATCH,
  WS16_CI_INTEGRATION
} from './contract.mjs';

export {
  WS16_REGISTRY_ID,
  WS16_FIELD_SCHEMAS,
  WS16_MODULE_DESCRIPTORS,
  WS16_MODULE_REGISTRY,
  WS16_REGISTRY,
  WS5_COMPAT_REGISTRY,
  WS16_REGISTRY_DESCRIPTOR,
  getWs16Descriptor,
  isWs16ModuleId,
  validateWs16ModuleProps,
  buildWs16VariantCatalog,
  ws16RegistrySummary
} from './descriptors.mjs';

export {
  WS16_VALIDATION_SCHEMA,
  WS16_VALIDATION_VERSION,
  WS16_VALIDATOR_CONTRACT,
  validateWs16Spec,
  validateDesignSpec,
  validateWs16ModuleFixtures,
  fixtureCaseCounts
} from './validation.mjs';

export {
  WS16_STYLE_CONTRIBUTIONS,
  WS16_STYLE_CONTRACT,
  buildWs16StyleCss
} from './styles.mjs';

export {
  WS16_MODULE_RENDERERS,
  WS16_RENDERER_IDS,
  WS16_DEFAULT_RENDERERS,
  WS16_DEFAULT_RENDERER_IDS,
  renderTeamPeopleGrid,
  renderTeamFeaturedPerson,
  renderBlogArticleGrid,
  renderBlogArticleList,
  renderBreadcrumbBanner,
  resolveRendererRegistry
} from './renderers.mjs';

export {
  WS16_COMPOSITION_ERROR_SCHEMA,
  WS16_COMPOSITION_ERROR_VERSION,
  WS16_COMPOSITION_VALIDATION_SCHEMA,
  WS16_COMPOSITION_VALIDATION_VERSION,
  WS16_BUNDLE_SCHEMA,
  WS16_BUNDLE_VERSION,
  Ws16CompositionError,
  validateWs16ForComposition,
  validateWs16Composition,
  buildWs16Provenance,
  buildWs16ExportManifest,
  validateWs16ExportManifest,
  validateWs16RenderResult,
  composeWs16Site,
  formatWs16CompositionErrors,
  wrapWs16CompositionError
} from './compose.mjs';

export { buildWs16Catalog } from './catalog.mjs';
