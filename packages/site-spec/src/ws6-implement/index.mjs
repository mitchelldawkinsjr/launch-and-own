// WS6 implementation entry point (M2 hub #313, work thread #332).
//
// Deterministic static composition target, page shell, required/optional module
// dependencies, local responsive assets, SEO/canonical/sitemap policy and a
// catalogue builder. Pure ESM: the Node-only CLI lives in ./cli.mjs. Consumers
// (WS7/WS8/WS9 and the wiring stream) import this slice directly or re-export
// it from the shared package entry after applying WS6_WIRING_PATCH.

export {
  WS6_SCHEMA,
  WS6_VERSION,
  COMPOSITION_SCHEMA,
  COMPOSITION_VERSION,
  COMPOSITION_VALIDATION_SCHEMA,
  COMPOSITION_VALIDATION_VERSION,
  CLI_SCHEMA,
  CLI_VERSION,
  CLI_COMMANDS,
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION,
  DEPENDENCY_PLAN_SCHEMA,
  DEPENDENCY_PLAN_VERSION,
  SEO_SCHEMA,
  SEO_VERSION,
  WS6_DEPENDENCIES,
  WS6_CONTRACT,
  WS6_WIRING_PATCH,
  WS6_CI_INTEGRATION
} from './contract.mjs';

export {
  OPTIONAL_CONTENT_FIELDS,
  REQUIRED_SPEC_FIELDS,
  OPTIONAL_DEPENDENCY_FALLBACKS,
  describeModuleDependencies,
  buildModuleDependencyPlan
} from './dependencies.mjs';

export {
  LOCAL_RESPONSIVE_ASSET_SCHEMA,
  LOCAL_RESPONSIVE_ASSET_VERSION,
  LOCAL_RESPONSIVE_ASSET_CONTRACT,
  createLocalAssetRecorder
} from './local-assets.mjs';

export {
  PAGE_LABELS,
  PAGE_HEADINGS,
  truncateText,
  buildPageMetadata,
  normalizeCanonicalOrigin,
  buildSitemapXml,
  buildRobotsTxt,
  buildSeo
} from './metadata.mjs';

export {
  DEFAULT_MODULE_RENDERERS,
  DEFAULT_RENDERER_IDS,
  resolveRendererRegistry
} from './renderers.mjs';

export {
  COMPOSITION_ERROR_SCHEMA,
  COMPOSITION_ERROR_VERSION,
  BUNDLE_SCHEMA,
  BUNDLE_VERSION,
  SiteCompositionError,
  validateForComposition,
  validateComposition,
  composeSite,
  composeStaticSite,
  formatCompositionErrors,
  wrapCompositionError,
  utf8Bytes,
  digestText
} from './compose.mjs';

export {
  CATALOG_SCHEMA,
  CATALOG_VERSION,
  buildCatalog
} from './catalog.mjs';
