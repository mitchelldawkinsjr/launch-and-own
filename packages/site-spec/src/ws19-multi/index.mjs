// WS19 multi-page / single-page composition entry point (M4 hub #313).
//
// Pure ESM core: contract, routes/validation, SEO, renderers and composition.
// Node-only adapters are ./cli.mjs and ./demo.mjs. Consumers import this slice
// directly or re-export it after the wiring stream applies WS19_WIRING_PATCH.

export {
  WS19_SCHEMA,
  WS19_VERSION,
  MULTI_PAGE_SPEC_SCHEMA,
  MULTI_PAGE_SPEC_VERSION,
  WS19_VALIDATION_SCHEMA,
  WS19_VALIDATION_VERSION,
  WS19_COMPOSITION_VALIDATION_SCHEMA,
  WS19_COMPOSITION_VALIDATION_VERSION,
  WS19_COMPOSITION_SCHEMA,
  WS19_COMPOSITION_VERSION,
  WS19_ROUTE_PLAN_SCHEMA,
  WS19_ROUTE_PLAN_VERSION,
  WS19_RENDER_RESULT_SCHEMA,
  WS19_RENDER_RESULT_VERSION,
  WS19_EXPORT_MANIFEST_SCHEMA,
  WS19_EXPORT_MANIFEST_VERSION,
  WS19_SEO_SCHEMA,
  WS19_SEO_VERSION,
  WS19_PREVIEW_SCHEMA,
  WS19_PREVIEW_VERSION,
  WS19_PROVENANCE_SCHEMA,
  WS19_PROVENANCE_VERSION,
  WS19_CLI_SCHEMA,
  WS19_CLI_VERSION,
  WS19_DEMO_SCHEMA,
  WS19_DEMO_VERSION,
  WS19_CATALOG_SCHEMA,
  WS19_CATALOG_VERSION,
  WS19_ERROR_SCHEMA,
  WS19_ERROR_VERSION,
  WS19_EXPORT_NOTICE,
  WS19_PREVIEW_NOTICE,
  WS19_BUILD_NOTICE,
  WS19_PAGE_TYPES,
  WS19_BASE_PAGE_TYPES,
  WS19_DETAIL_PAGE_TYPES,
  WS19_NAV_PAGE_TYPES,
  WS19_PAGE_LABELS,
  WS19_ROUTE_PATTERNS,
  WS19_DETAIL_ROUTE_KINDS,
  WS19_SHELL_SLOTS,
  WS19_COLLECTION_INDEX_MODULE,
  WS19_COLLECTION_DETAIL_MODULE,
  WS19_BUILTIN_SECTION_MODULES,
  WS19_LIMITS,
  WS19_SLUG_PATTERN,
  WS19_SECTION_KEY_PATTERN,
  WS19_RESERVED_SLUGS,
  WS19_FORBIDDEN_HOSTING_SEGMENTS,
  WS19_CONTRACT,
  WS19_DEPENDENCIES,
  WS19_WIRING_PATCH,
  WS19_CI_INTEGRATION
} from './contract.mjs';

export {
  validateWs19Slug,
  isSafeWs19UrlPath,
  isSafeWs19FilePath,
  buildWs19RoutePlan,
  validateWs19RoutePlan,
  resolveWs19Route,
  routeForPageType,
  routeForPageId,
  routeForCollectionEntry,
  buildBreadcrumbs,
  validateWs19Link,
  formatWs19Errors
} from './routes.mjs';

export {
  buildWs19PageMetadata,
  buildWs19Seo
} from './seo.mjs';

export {
  renderWs19Header,
  renderWs19Footer,
  renderWs19Breadcrumbs,
  renderWs19PageHeading,
  renderWs19CollectionIndex,
  renderWs19CollectionDetail
} from './renderers.mjs';

export {
  validateWs19Spec,
  validateWs19CollectionRouteInputs,
  ws19SpecDigest
} from './validation.mjs';

export {
  buildWs19Catalog
} from './catalog.mjs';

export {
  WS19_COMPOSITION_ERROR_SCHEMA,
  WS19_COMPOSITION_ERROR_VERSION,
  WS19_BUNDLE_SCHEMA,
  WS19_BUNDLE_VERSION,
  Ws19CompositionError,
  validateWs19ForComposition,
  validateWs19Composition,
  buildWs19Provenance,
  createWs19ExactPreview,
  verifyWs19ExactPreview,
  validateWs19ExportManifest,
  composeWs19Site,
  composeMultiPageSite,
  formatWs19CompositionErrors,
  wrapWs19CompositionError,
  utf8Bytes,
  digestText
} from './compose.mjs';
