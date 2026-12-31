// WS20 local module catalog and website preview entry point (M4 hub #313).
//
// Pure ESM core exports catalog, machine-readable registry, generated preview
// config, brand controls, site/module preview composition, exact preview bundle,
// route map and validators. Node-only adapters are ./cli.mjs and ./demo.mjs.
// Consumers import this slice directly or via the wiring stream's re-export.

export {
  WS20_SCHEMA,
  WS20_VERSION,
  WS20_CATALOG_SCHEMA,
  WS20_CATALOG_VERSION,
  WS20_REGISTRY_SCHEMA,
  WS20_REGISTRY_VERSION,
  WS20_VALIDATION_SCHEMA,
  WS20_VALIDATION_VERSION,
  WS20_PREVIEW_CONFIG_SCHEMA,
  WS20_PREVIEW_CONFIG_VERSION,
  WS20_PREVIEW_SCHEMA,
  WS20_PREVIEW_VERSION,
  WS20_SITE_PREVIEW_SCHEMA,
  WS20_SITE_PREVIEW_VERSION,
  WS20_MODULE_PREVIEW_SCHEMA,
  WS20_MODULE_PREVIEW_VERSION,
  WS20_POLICY_SCHEMA,
  WS20_POLICY_VERSION,
  WS20_BRAND_CONTROLS_SCHEMA,
  WS20_BRAND_CONTROLS_VERSION,
  WS20_AI_GUIDE_SCHEMA,
  WS20_AI_GUIDE_VERSION,
  WS20_CLI_SCHEMA,
  WS20_CLI_VERSION,
  WS20_DEMO_SCHEMA,
  WS20_DEMO_VERSION,
  WS20_ERROR_SCHEMA,
  WS20_ERROR_VERSION,
  WS20_EXPORT_NOTICE,
  WS20_PREVIEW_NOTICE,
  WS20_CATALOG_NOTICE,
  WS20_SNAPSHOT_NOTICE,
  WS20_DEVICE_WIDTHS,
  WS20_BREAKPOINTS,
  WS20_LIMITS,
  WS20_SECURITY_POLICY,
  WS20_BUNDLED_SITE_DEFINITIONS,
  WS20_BUNDLED_SITE_IDS,
  WS20_MODULE_PREVIEW_POLICY,
  WS20_CONTRACT,
  WS20_DEPENDENCIES,
  WS20_WIRING_PATCH,
  WS20_CI_INTEGRATION
} from './contract.mjs';

export {
  Ws20LocalError
} from './shared.mjs';

export {
  WS20_BRAND_CONTROL_KEYS,
  buildWs20BrandControls,
  validateWs20BrandControls,
  extractWs20AppearanceBase,
  applyWs20BrandControls
} from './brand.mjs';

export {
  detectWs20SiteKind,
  validateWs20SiteInput,
  formatWs20Errors,
  validateWs20PreviewConfig,
  validateWs20Catalog,
  validateWs20Registry,
  validateWs20PreviewPolicy,
  validateWs20PreviewBundle
} from './validation.mjs';

export {
  getWs20BundledSiteInputs,
  composeWs20SitePreview,
  buildWs20PreviewConfigFromSitePreviews,
  buildWs20PreviewConfig,
  renderWs20ModulePreviews
} from './preview.mjs';

export {
  buildWs20Catalog,
  buildWs20Registry
} from './catalog.mjs';

export {
  buildWs20PreviewIndexHtml,
  composeWs20Preview,
  buildWs20PreviewRouteMap
} from './bundle.mjs';

export {
  WS20_SNAPSHOT_FILES,
  buildWs20Snapshots
} from './snapshots.mjs';
