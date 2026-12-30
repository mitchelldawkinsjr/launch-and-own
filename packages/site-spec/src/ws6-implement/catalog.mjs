// WS6 catalogue builder (M2 hub #313, work thread #332).
//
// Deterministic metadata for the CLI catalog command and consumers: registered
// reviewed modules with required/optional dependency descriptors, presets,
// design-system primitives/breakpoints, static routes, local responsive asset
// contract, SEO policy, CLI commands and the scoped wiring patch. Pure ESM; no
// Node built-ins, network or filesystem.

import {
  ASSET_RULES,
  PRESETS,
  PRESET_IDS,
  ROUTE_RULES,
  ROUTES
} from '../../../../src/ws2-define/index.mjs';
import {
  BREAKPOINTS,
  FOCUS_CONTRACT,
  PRIMITIVE_FAMILIES,
  PRIMITIVE_NAMES,
  REDUCED_MOTION_CONTRACT,
  RESPONSIVE_CONTRACT
} from '../../design-system/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  describeModuleDescriptor,
  describeRegistry,
  listRegisteredModules
} from '../ws5-implement/index.mjs';
import {
  CLI_COMMANDS,
  CLI_SCHEMA,
  CLI_VERSION,
  WS6_CI_INTEGRATION,
  WS6_CONTRACT,
  WS6_DEPENDENCIES,
  WS6_WIRING_PATCH
} from './contract.mjs';
import {
  describeModuleDependencies,
  OPTIONAL_CONTENT_FIELDS,
  OPTIONAL_DEPENDENCY_FALLBACKS,
  REQUIRED_SPEC_FIELDS
} from './dependencies.mjs';
import { LOCAL_RESPONSIVE_ASSET_CONTRACT } from './local-assets.mjs';
import { PAGE_LABELS } from './metadata.mjs';
import { DEFAULT_RENDERER_IDS } from './renderers.mjs';

export const CATALOG_SCHEMA = 'launch-and-own/ws6-catalog';
export const CATALOG_VERSION = 1;

export function buildCatalog({ registry = DEFAULT_MODULE_REGISTRY } = {}) {
  const registrySummary = describeRegistry(registry);
  const descriptors = listRegisteredModules(registry);
  const modules = descriptors.map(descriptor => {
    const described = describeModuleDescriptor(descriptor);
    const dependencies = describeModuleDependencies(descriptor);
    return Object.freeze({
      id: described.id,
      family: described.family,
      variant: described.variant,
      kind: described.kind,
      label: described.label,
      description: described.description,
      version: described.version,
      contractVersion: described.contractVersion,
      defaultPage: described.defaultPage,
      order: described.order,
      shellSlot: described.shellSlot,
      presetSupport: described.presetSupport,
      bindings: described.bindings,
      requires: described.requires,
      dependencies,
      propSchema: described.propSchema,
      rendererAvailable: DEFAULT_RENDERER_IDS.includes(described.id)
    });
  });
  return Object.freeze({
    schema: CATALOG_SCHEMA,
    version: CATALOG_VERSION,
    cli: Object.freeze({
      schema: CLI_SCHEMA,
      version: CLI_VERSION,
      commands: CLI_COMMANDS,
      usage: WS6_CONTRACT.cli.usage
    }),
    contract: WS6_CONTRACT,
    dependencies: WS6_DEPENDENCIES,
    wiring: Object.freeze({
      patch: WS6_WIRING_PATCH,
      ci: WS6_CI_INTEGRATION
    }),
    registry: registrySummary,
    modules: Object.freeze(modules),
    moduleCount: modules.length,
    dependencyVocabulary: Object.freeze({
      optionalContentFields: OPTIONAL_CONTENT_FIELDS,
      requiredSpecFields: REQUIRED_SPEC_FIELDS,
      optionalFallbacks: OPTIONAL_DEPENDENCY_FALLBACKS
    }),
    rendererIds: DEFAULT_RENDERER_IDS,
    presets: Object.freeze(PRESET_IDS.map(id => Object.freeze({
      id,
      name: PRESETS[id].name,
      direction: PRESETS[id].direction,
      defaultColorMode: PRESETS[id].defaultColorMode,
      defaultDensity: PRESETS[id].defaultDensity,
      supportedModuleIds: PRESETS[id].supportedModuleIds,
      defaultModules: PRESETS[id].defaultModules
    }))),
    designSystem: Object.freeze({
      breakpoints: BREAKPOINTS,
      primitiveFamilies: PRIMITIVE_FAMILIES,
      primitiveNames: PRIMITIVE_NAMES,
      focus: FOCUS_CONTRACT,
      reducedMotion: REDUCED_MOTION_CONTRACT,
      responsive: RESPONSIVE_CONTRACT
    }),
    routes: Object.freeze(ROUTES.map(route => Object.freeze({
      id: route.id,
      page: route.page,
      label: route.label,
      urlPath: route.urlPath,
      urlAliases: route.urlAliases,
      filePath: route.filePath
    }))),
    routeRules: Object.freeze({
      allowedLayouts: ROUTE_RULES.allowedLayouts,
      outputsByLayout: ROUTE_RULES.outputsByLayout,
      allowedUrlPaths: ROUTE_RULES.allowedUrlPaths,
      forbiddenNames: ROUTE_RULES.forbiddenNames
    }),
    pageLabels: PAGE_LABELS,
    assets: Object.freeze({
      pipeline: 'disabled-pending-asset-contract',
      enabled: ASSET_RULES.enabled,
      status: ASSET_RULES.status,
      localResponsive: LOCAL_RESPONSIVE_ASSET_CONTRACT
    }),
    seo: Object.freeze({
      titleAndDescription: 'Always emitted per page from validated spec content.',
      canonicalOrigin: 'Optional explicit strict https origin; never inferred.',
      withoutOrigin: 'No canonical URLs, sitemap.xml or robots.txt.',
      withOrigin: 'public/sitemap.xml and public/robots.txt plus canonical URLs in the SEO manifest.',
      canonicalHtmlLinkEmitted: false
    })
  });
}
