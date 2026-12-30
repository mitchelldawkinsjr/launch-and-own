// WS7 implementation entry point (M2 hub #313, work thread #333).
//
// Original shell and content variants: navigation.classic, footer.simple,
// hero.split, about.split-story and services.icon-grid. Pure ESM: the Node-only
// CLI and demo live in ./cli.mjs and ./demo.mjs. Consumers import this slice
// directly or re-export it from the shared package entry after applying
// WS7_WIRING_PATCH.

export {
  WS7_SCHEMA,
  WS7_VERSION,
  WS7_VALIDATION_SCHEMA,
  WS7_VALIDATION_VERSION,
  WS7_BUNDLE_SCHEMA,
  WS7_BUNDLE_VERSION,
  WS7_RENDER_RESULT_SCHEMA,
  WS7_RENDER_RESULT_VERSION,
  WS7_CATALOG_SCHEMA,
  WS7_CATALOG_VERSION,
  WS7_FIXTURE_SCHEMA,
  WS7_FIXTURE_VERSION,
  WS7_VARIANT_IDS,
  WS7_VARIANT_SET,
  WS7_VARIANTS,
  WS7_BEHAVIOR_CONTRACT,
  WS7_CONTRACT,
  WS7_DEPENDENCIES,
  WS7_WIRING_PATCH,
  WS7_CI_INTEGRATION
} from './contract.mjs';

export {
  WS7_REGISTRY_ID,
  WS7_MODULES,
  WS7_VARIANT_DESCRIPTOR_INDEX,
  WS7_MODULE_REGISTRY,
  validateVariantSite,
  describeVariantRegistry,
  isVariantScopeKey,
  variantScopeErrors
} from './variants.mjs';

export {
  WS7_RENDERERS,
  WS7_RENDERER_IDS,
  resolveVariantRenderers,
  renderNavigationClassic,
  renderFooterSimple,
  renderHeroSplit,
  renderAboutSplitStory,
  renderServicesIconGrid
} from './renderers.mjs';

export {
  WS7_BREAKPOINTS,
  buildVariantSupplementalCss,
  buildVariantCss,
  validateVariantCss
} from './styles.mjs';

export {
  WS7_ERROR_SCHEMA,
  WS7_ERROR_VERSION,
  Ws7CompositionError,
  validateVariantComposition,
  validateVariantCompositionSite,
  validateForVariantComposition,
  buildVariantProvenance,
  validateVariantExportManifest,
  composeVariantSite,
  composeStaticVariantSite,
  formatVariantErrors,
  wrapVariantCompositionError
} from './compose.mjs';

export {
  WS7_FIXTURE_FILES,
  buildVariantCatalog
} from './catalog.mjs';

export {
  validateVariantFixtureSpec,
  validateVariantModuleFixtureSet,
  variantModuleFixtureSetDigest
} from './fixtures.mjs';
