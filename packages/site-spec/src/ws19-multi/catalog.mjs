// WS19 catalog builder (M4 hub #313).
//
// Deterministic machine-readable summary of the WS19 page/route/layout model,
// shell variants, built-in section modules and reusable WS17 content modules.
// Pure ESM: no Node built-ins, network or callbacks.

import {
  WS17_VARIANT_IDS,
  getWs17Descriptor,
  ws17RegistrySummary
} from '../ws17-registry/index.mjs';
import {
  MULTI_PAGE_SPEC_SCHEMA,
  MULTI_PAGE_SPEC_VERSION,
  WS19_BUILTIN_SECTION_MODULES,
  WS19_CATALOG_SCHEMA,
  WS19_CATALOG_VERSION,
  WS19_CI_INTEGRATION,
  WS19_CONTRACT,
  WS19_DEPENDENCIES,
  WS19_DETAIL_PAGE_TYPES,
  WS19_DETAIL_ROUTE_KINDS,
  WS19_LIMITS,
  WS19_NAV_PAGE_TYPES,
  WS19_PAGE_LABELS,
  WS19_PAGE_TYPES,
  WS19_RESERVED_SLUGS,
  WS19_ROUTE_PATTERNS,
  WS19_SECTION_KEY_PATTERN,
  WS19_SHELL_SLOTS,
  WS19_SLUG_PATTERN,
  WS19_WIRING_PATCH
} from './contract.mjs';

export function buildWs19Catalog() {
  const reusableModules = WS17_VARIANT_IDS.map(id => {
    const descriptor = getWs17Descriptor(id);
    return Object.freeze({
      id: descriptor.id,
      family: descriptor.family,
      variant: descriptor.variant,
      kind: descriptor.kind,
      shellSlot: descriptor.shellSlot ?? null,
      version: descriptor.version,
      presetSupport: descriptor.presetSupport,
      usableAsSection: descriptor.kind === 'content',
      usableAsShell: descriptor.kind === 'shell'
    });
  });
  return Object.freeze({
    schema: WS19_CATALOG_SCHEMA,
    version: WS19_CATALOG_VERSION,
    spec: Object.freeze({
      schema: MULTI_PAGE_SPEC_SCHEMA,
      version: MULTI_PAGE_SPEC_VERSION,
      layouts: Object.freeze(['single-page', 'multi-page'])
    }),
    pageTypes: WS19_PAGE_TYPES,
    basePageTypes: Object.freeze(WS19_PAGE_TYPES.filter(page => !WS19_DETAIL_PAGE_TYPES.includes(page))),
    detailPageTypes: WS19_DETAIL_PAGE_TYPES,
    navPageTypes: WS19_NAV_PAGE_TYPES,
    pageLabels: WS19_PAGE_LABELS,
    routePatterns: WS19_ROUTE_PATTERNS,
    detailRouteCollections: WS19_DETAIL_ROUTE_KINDS,
    shellSlots: WS19_SHELL_SLOTS,
    builtinSectionModules: WS19_BUILTIN_SECTION_MODULES,
    reusableModules,
    reusableModuleCount: reusableModules.length,
    registry: ws17RegistrySummary(),
    limits: WS19_LIMITS,
    patterns: Object.freeze({
      slug: WS19_SLUG_PATTERN.source,
      sectionKey: WS19_SECTION_KEY_PATTERN.source,
      reservedSlugs: WS19_RESERVED_SLUGS
    }),
    contract: WS19_CONTRACT,
    dependencies: WS19_DEPENDENCIES,
    wiring: Object.freeze({
      patch: WS19_WIRING_PATCH,
      ci: WS19_CI_INTEGRATION
    })
  });
}
