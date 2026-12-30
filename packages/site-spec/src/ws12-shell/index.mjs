// WS12 shell and hero slice entry point (M3 hub #313, work thread #356).
//
// Original shell and hero variants: navigation.centered, navigation.overlay,
// footer.multi-column, hero.centered and hero.slider. Pure ESM: the Node-only
// CLI and demo live in ./cli.mjs and ./demo.mjs. Consumers import this slice
// directly or re-export it from the shared package entry after applying
// WS12_WIRING_PATCH.

export {
  WS12_SCHEMA,
  WS12_VERSION,
  WS12_MODULE_VARIANTS_SCHEMA,
  WS12_MODULE_VARIANTS_VERSION,
  WS12_MODULE_FIXTURES_SCHEMA,
  WS12_MODULE_FIXTURES_VERSION,
  WS12_VALIDATION_SCHEMA,
  WS12_VALIDATION_VERSION,
  WS12_COMPOSITION_SCHEMA,
  WS12_COMPOSITION_VERSION,
  WS12_RENDER_RESULT_SCHEMA,
  WS12_RENDER_RESULT_VERSION,
  WS12_EXPORT_MANIFEST_SCHEMA,
  WS12_EXPORT_MANIFEST_VERSION,
  WS12_EXPORT_NOTICE,
  WS12_CATALOG_SCHEMA,
  WS12_CATALOG_VERSION,
  WS12_FIXTURE_SCHEMA,
  WS12_FIXTURE_VERSION,
  WS12_CLI_SCHEMA,
  WS12_CLI_VERSION,
  WS12_DEMO_SCHEMA,
  WS12_DEMO_VERSION,
  WS12_VARIANT_IDS,
  WS12_VARIANT_SET,
  WS12_VARIANTS,
  WS12_SLIDER_BEHAVIOR,
  WS12_ACCESSIBILITY_CONTRACT,
  WS12_BEHAVIOR_CONTRACT,
  WS12_CONTRACT,
  WS12_DEPENDENCIES,
  WS12_WIRING_PATCH,
  WS12_CI_INTEGRATION
} from './contract.mjs';

export {
  WS12_REGISTRY_ID,
  WS12_FIELD_SCHEMAS,
  WS12_MODULE_DESCRIPTORS,
  WS12_MODULE_REGISTRY,
  WS12_COMPAT_REGISTRY,
  WS12_REGISTRY_DESCRIPTOR,
  getWs12Descriptor,
  isWs12ModuleId,
  validateWs12ModuleProps,
  buildWs12VariantCatalog,
  ws12RegistrySummary
} from './descriptors.mjs';

export {
  validateWs12Spec,
  validateDesignSpec,
  isWs12Variant
} from './validation.mjs';

export {
  WS12_RENDERERS,
  WS12_RENDERER_IDS,
  heroSlideAnchorId,
  renderNavigationCentered,
  renderNavigationOverlay,
  renderFooterMultiColumn,
  renderHeroCentered,
  renderHeroSlider,
  resolveRendererRegistry
} from './renderers.mjs';

export {
  WS12_BREAKPOINTS,
  buildWs12SupplementalCss,
  buildWs12Css,
  validateWs12Css
} from './styles.mjs';

export {
  WS12_ERROR_SCHEMA,
  WS12_ERROR_VERSION,
  Ws12CompositionError,
  validateWs12ForComposition,
  buildWs12Provenance,
  buildWs12ExportManifest,
  validateWs12ExportManifest,
  validateWs12RenderResult,
  composeWs12Site,
  composeStaticWs12Site,
  formatWs12Errors,
  wrapWs12CompositionError
} from './compose.mjs';

export {
  WS12_FIXTURE_FILES,
  buildWs12Catalog,
  buildVariantCatalog
} from './catalog.mjs';

export {
  validateWs12FixtureSpec,
  validateWs12ModuleFixtureSet,
  ws12ModuleFixtureSetDigest
} from './fixtures.mjs';
