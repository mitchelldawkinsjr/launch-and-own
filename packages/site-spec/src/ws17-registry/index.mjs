// WS17 reconciled registry entry point (M3 hub #313, work thread #361).
//
// Integrates the 10 accepted M2 foundation variants and the 25 new WS12-WS16
// variants into one 35-variant / 18-family catalog registry, with fixture,
// dependency, versioning, ID, token contrast, duplication and per-module
// isolated-rendering validation. Pure ESM core; Node adapters are ./cli.mjs and
// ./demo.mjs. Consumers import this slice directly or re-export it after the
// wiring stream applies WS17_WIRING_PATCH.

export {
  WS17_SCHEMA,
  WS17_VERSION,
  WS17_MODULE_VARIANTS_SCHEMA,
  WS17_MODULE_VARIANTS_VERSION,
  WS17_FIXTURE_SCHEMA,
  WS17_FIXTURE_VERSION,
  WS17_CATALOG_SCHEMA,
  WS17_CATALOG_VERSION,
  WS17_REPORT_SCHEMA,
  WS17_REPORT_VERSION,
  WS17_RENDER_RESULT_SCHEMA,
  WS17_RENDER_RESULT_VERSION,
  WS17_CLI_SCHEMA,
  WS17_CLI_VERSION,
  WS17_DEMO_SCHEMA,
  WS17_DEMO_VERSION,
  WS17_ERROR_SCHEMA,
  WS17_ERROR_VERSION,
  WS17_EXPORT_NOTICE,
  WS17_REGISTRY_ID,
  WS17_FOUNDATION_VARIANT_COUNT,
  WS17_NEW_VARIANT_COUNT,
  WS17_TOTAL_VARIANT_COUNT,
  WS17_TOTAL_FAMILY_COUNT,
  WS17_TOKEN_COUNT,
  WS17_PRESET_APPEARANCES,
  WS17_ISOLATION,
  WS17_SLICE_DEFINITIONS,
  WS17_CONTRACT,
  WS17_DEPENDENCIES,
  WS17_WIRING_PATCH,
  WS17_CI_INTEGRATION
} from './contract.mjs';

export {
  WS17_SLICE_SOURCES,
  WS17_SOURCE_ENTRIES,
  WS17_MODULE_DESCRIPTORS,
  WS17_MODULE_REGISTRY,
  WS17_REGISTRY,
  WS17_VARIANT_IDS,
  WS17_VARIANT_SET,
  WS17_LIBRARY_BY_ID,
  WS17_SOURCE_BY_ID,
  WS17_SOURCE_DESCRIPTOR_BY_ID,
  WS17_RENDERERS,
  WS17_RENDERER_SOURCES,
  WS17_FOUNDATION_IDS,
  WS17_NEW_VARIANT_IDS,
  WS17_FAMILY_IDS,
  WS17_PLANNED_BY_ID,
  isWs17ModuleId,
  getWs17Descriptor,
  getWs17SourceDescriptor,
  getWs17Renderer,
  getWs17PropsMode,
  describeWs17Descriptor,
  validateWs17ModuleProps,
  buildWs17VariantCatalog,
  ws17RegistrySummary
} from './registry.mjs';

export {
  styleStrategyFor,
  styleMarkersFor,
  getWs17StyleContribution,
  describeWs17Styles
} from './styles.mjs';

export {
  validateWs17ModuleFixtures,
  fixtureCaseCounts,
  fixtureCasesForVariant
} from './fixtures.mjs';

export {
  Ws17RegistryError,
  isolatedSlotFor,
  buildIsolatedContext,
  buildIsolatedCss,
  renderIsolatedModule
} from './render.mjs';

export {
  buildWs17Catalog,
  buildWs17VariantManifest,
  getWs17ManifestEntry
} from './catalog.mjs';

export {
  findDuplicateRendererFunctions,
  findDuplicateLayouts,
  buildWs17ReconciliationReport,
  reconcileWs17Registry,
  validateWs17ReconciliationReport,
  formatWs17Errors,
  describeWs17Registry
} from './validation.mjs';
