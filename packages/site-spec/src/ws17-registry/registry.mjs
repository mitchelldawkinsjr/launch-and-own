// WS17 reconciled descriptor registry, renderer table and module helpers
// (M3 hub #313, work thread #361).
//
// Integrates the 10 accepted M2 foundation variants (WS7 + WS8) with the 25
// newly reviewed WS12-WS16 variants into one explicit WS5 registry. The frozen
// 14-variant default registry and every slice registry stay untouched; the
// reconciled registry reuses live slice descriptors and renderer functions
// without copying templates or reimplementing variants.

import {
  DEFAULT_MODULE_REGISTRY,
  createModuleRegistry,
  describeModuleDescriptor,
  describeRegistry,
  validateModuleRegistry,
  validateSchemaValue
} from '../ws5-implement/index.mjs';
import {
  ws7,
  ws8,
  ws11,
  ws12,
  ws13,
  ws14,
  ws15,
  ws16
} from './repository.mjs';
import {
  WS17_FOUNDATION_VARIANT_COUNT,
  WS17_MODULE_VARIANTS_SCHEMA,
  WS17_MODULE_VARIANTS_VERSION,
  WS17_NEW_VARIANT_COUNT,
  WS17_REGISTRY_ID,
  WS17_SLICE_DEFINITIONS,
  WS17_TOTAL_FAMILY_COUNT,
  WS17_TOTAL_VARIANT_COUNT
} from './contract.mjs';

const SLICE_MODULES = Object.freeze({
  ws7,
  ws8,
  ws12,
  ws13,
  ws14,
  ws15,
  ws16
});

function descriptorsFor(key) {
  if (key === 'ws7') return ws7.WS7_MODULES;
  if (key === 'ws8') return ws8.WS8_MODULE_DESCRIPTORS;
  if (key === 'ws12') return ws12.WS12_MODULE_DESCRIPTORS;
  if (key === 'ws13') return ws13.WS13_MODULE_DESCRIPTORS;
  if (key === 'ws14') return ws14.WS14_MODULE_DESCRIPTORS;
  if (key === 'ws15') return ws15.WS15_MODULE_DESCRIPTORS;
  if (key === 'ws16') return ws16.WS16_MODULE_DESCRIPTORS;
  return [];
}

function variantsFor(key) {
  if (key === 'ws7') return ws7.WS7_VARIANT_IDS;
  if (key === 'ws8') return ws8.WS8_MODULE_IDS;
  if (key === 'ws12') return ws12.WS12_VARIANT_IDS;
  if (key === 'ws13') return ws13.WS13_MODULE_IDS;
  if (key === 'ws14') return ws14.WS14_VARIANT_IDS;
  if (key === 'ws15') return ws15.WS15_MODULE_IDS;
  if (key === 'ws16') return ws16.WS16_MODULE_IDS;
  return [];
}

function registryFor(key) {
  if (key === 'ws7') return ws7.WS7_MODULE_REGISTRY;
  if (key === 'ws8') return ws8.WS8_MODULE_REGISTRY;
  if (key === 'ws12') return ws12.WS12_MODULE_REGISTRY;
  if (key === 'ws13') return ws13.WS13_MODULE_REGISTRY;
  if (key === 'ws14') return ws14.WS14_MODULE_REGISTRY;
  if (key === 'ws15') return ws15.WS15_MODULE_REGISTRY;
  if (key === 'ws16') return ws16.WS16_MODULE_REGISTRY;
  return null;
}

function renderersFor(key) {
  if (key === 'ws7') return ws7.WS7_RENDERERS;
  if (key === 'ws8') return ws8.WS8_MODULE_RENDERERS;
  if (key === 'ws12') return ws12.WS12_RENDERERS;
  if (key === 'ws13') return ws13.WS13_MODULE_RENDERERS;
  if (key === 'ws14') return ws14.WS14_RENDERERS;
  if (key === 'ws15') return ws15.WS15_MODULE_RENDERERS;
  if (key === 'ws16') return ws16.WS16_MODULE_RENDERERS;
  return null;
}

export const WS17_SLICE_SOURCES = Object.freeze(WS17_SLICE_DEFINITIONS.map(definition => {
  const moduleNamespace = SLICE_MODULES[definition.key];
  return Object.freeze({
    ...definition,
    moduleNamespace,
    descriptors: Object.freeze([...descriptorsFor(definition.key)]),
    variantIds: Object.freeze([...variantsFor(definition.key)]),
    registry: registryFor(definition.key),
    renderers: renderersFor(definition.key)
  });
}));

const sourceEntries = [];
for (const source of WS17_SLICE_SOURCES) {
  for (const descriptor of source.descriptors) {
    const renderer = source.renderers[descriptor.id];
    sourceEntries.push(Object.freeze({
      descriptor,
      renderer,
      streamId: source.streamId,
      library: source.library,
      sourceDir: source.sourceDir,
      foundation: source.foundation,
      sliceKey: source.key
    }));
  }
}

export const WS17_SOURCE_ENTRIES = Object.freeze(sourceEntries);
export const WS17_MODULE_DESCRIPTORS = Object.freeze(WS17_SOURCE_ENTRIES.map(entry => entry.descriptor));

export const WS17_MODULE_REGISTRY = createModuleRegistry(WS17_MODULE_DESCRIPTORS, {
  id: WS17_REGISTRY_ID
});
export const WS17_REGISTRY = WS17_MODULE_REGISTRY;

export const WS17_VARIANT_IDS = Object.freeze(WS17_MODULE_DESCRIPTORS.map(descriptor => descriptor.id));
export const WS17_VARIANT_SET = new Set(WS17_VARIANT_IDS);

export const WS17_LIBRARY_BY_ID = Object.freeze(Object.fromEntries(
  WS17_SOURCE_ENTRIES.map(entry => [entry.descriptor.id, entry.library])
));

export const WS17_SOURCE_BY_ID = Object.freeze(Object.fromEntries(
  WS17_SOURCE_ENTRIES.map(entry => [entry.descriptor.id, Object.freeze({
    library: entry.library,
    streamId: entry.streamId,
    sourceDir: entry.sourceDir,
    foundation: entry.foundation,
    sliceKey: entry.sliceKey
  })])
));

export const WS17_SOURCE_DESCRIPTOR_BY_ID = Object.freeze(Object.fromEntries(
  WS17_SOURCE_ENTRIES.map(entry => [entry.descriptor.id, entry.descriptor])
));

export const WS17_RENDERERS = Object.freeze(Object.fromEntries(
  WS17_SOURCE_ENTRIES.map(entry => [entry.descriptor.id, entry.renderer])
));

export const WS17_RENDERER_SOURCES = Object.freeze(Object.fromEntries(
  WS17_SOURCE_ENTRIES.map(entry => [entry.descriptor.id, Object.freeze({
    library: entry.library,
    sourceDir: entry.sourceDir,
    rendererId: entry.descriptor.id
  })])
));

export const WS17_FOUNDATION_IDS = Object.freeze(WS17_SOURCE_ENTRIES
  .filter(entry => entry.foundation)
  .map(entry => entry.descriptor.id));

export const WS17_NEW_VARIANT_IDS = Object.freeze(WS17_SOURCE_ENTRIES
  .filter(entry => !entry.foundation)
  .map(entry => entry.descriptor.id));

export const WS17_FAMILY_IDS = Object.freeze([...new Set(
  WS17_MODULE_DESCRIPTORS.map(descriptor => descriptor.family)
)]);

export const WS17_PLANNED_BY_ID = Object.freeze(Object.fromEntries(
  ws11.WS11_PLANNED_VARIANTS.map(entry => [entry.id, entry])
));

export function isWs17ModuleId(moduleId) {
  return typeof moduleId === 'string' && WS17_VARIANT_SET.has(moduleId);
}

export function getWs17Descriptor(moduleId) {
  return typeof moduleId === 'string' ? WS17_MODULE_REGISTRY.get(moduleId) : null;
}

export function getWs17SourceDescriptor(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS17_SOURCE_DESCRIPTOR_BY_ID, moduleId)
    ? WS17_SOURCE_DESCRIPTOR_BY_ID[moduleId]
    : null;
}

export function getWs17Renderer(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS17_RENDERERS, moduleId)
    ? WS17_RENDERERS[moduleId]
    : null;
}

export function getWs17PropsMode(moduleId) {
  if (!isWs17ModuleId(moduleId)) return null;
  const planned = WS17_PLANNED_BY_ID[moduleId];
  if (planned) return planned.propsMode;
  const descriptor = WS17_MODULE_REGISTRY.get(moduleId);
  const fields = Object.values(descriptor.propSchema.fields);
  if (fields.length > 0 && fields.every(field =>
    typeof field.source === 'string' && field.source.startsWith('spec.'))) {
    return 'spec-bound';
  }
  return 'module-props';
}

export function describeWs17Descriptor(moduleId) {
  const descriptor = getWs17Descriptor(moduleId);
  if (!descriptor) return null;
  const described = describeModuleDescriptor(descriptor);
  return Object.freeze({
    ...described,
    library: WS17_LIBRARY_BY_ID[moduleId],
    streamId: WS17_SOURCE_BY_ID[moduleId].streamId,
    sourceDir: WS17_SOURCE_BY_ID[moduleId].sourceDir,
    propsMode: getWs17PropsMode(moduleId)
  });
}

function invalidResult(moduleId, errors, path) {
  return Object.freeze({
    ok: false,
    moduleId: typeof moduleId === 'string' ? moduleId : null,
    schemaVersion: null,
    values: Object.freeze({}),
    errors: Object.freeze(errors.map(entry => Object.freeze({
      code: typeof entry?.code === 'string' ? entry.code : 'invalid_module_props',
      path: typeof entry?.path === 'string' ? entry.path : path,
      message: typeof entry?.message === 'string' ? entry.message : 'Invalid module props'
    })))
  });
}

// Validate module-level props through the owning slice validator so slice
// specific rules (for example WS16 internal link semantics) stay authoritative.
export function validateWs17ModuleProps(moduleId, props, {
  path = 'props',
  context = {}
} = {}) {
  if (!isWs17ModuleId(moduleId)) {
    return invalidResult(moduleId, [{
      code: 'unknown_ws17_module_id',
      path,
      message: 'Unknown WS17 module id: ' + String(moduleId)
    }], path);
  }
  const library = WS17_LIBRARY_BY_ID[moduleId];
  let result;
  try {
    if (library === 'ws8-implement' && ws8.isWs8ModuleId(moduleId)) {
      result = ws8.validateWs8ModuleProps(moduleId, props, { path, context });
    } else if (library === 'ws12-shell' && ws12.isWs12ModuleId(moduleId)) {
      result = ws12.validateWs12ModuleProps(moduleId, props, { path, context });
    } else if (library === 'ws13-service') {
      result = ws13.validateWs13ModuleProps(moduleId, props, { path, context });
    } else if (library === 'ws15-conversion' && ws15.isWs15ModuleId(moduleId)) {
      result = ws15.validateWs15ModuleProps(moduleId, props, { path, context });
    } else if (library === 'ws16-people' && ws16.isWs16ModuleId(moduleId)) {
      result = ws16.validateWs16ModuleProps(moduleId, props, { path, context });
    } else {
      const descriptor = WS17_MODULE_REGISTRY.get(moduleId);
      result = validateSchemaValue(descriptor.propSchema, props, { path, context });
    }
  } catch (error) {
    return invalidResult(moduleId, [{
      code: typeof error?.code === 'string' ? error.code : 'module_props_validation_failed',
      path,
      message: error instanceof Error ? error.message : 'Module props validation failed'
    }], path);
  }
  if (!result || typeof result !== 'object') {
    return invalidResult(moduleId, [{
      code: 'module_props_validation_failed',
      path,
      message: 'Module props validator returned no result'
    }], path);
  }
  const errors = Array.isArray(result.errors) ? result.errors : [];
  return Object.freeze({
    ok: result.ok === true && errors.length === 0,
    moduleId,
    schemaVersion: result.schemaVersion ?? null,
    values: result.values ?? Object.freeze({}),
    errors: Object.freeze(errors.map(entry => Object.freeze({
      code: typeof entry?.code === 'string' ? entry.code : 'invalid_module_props',
      path: typeof entry?.path === 'string' ? entry.path : path,
      message: typeof entry?.message === 'string' ? entry.message : 'Invalid module props'
    })))
  });
}

export function buildWs17VariantCatalog() {
  const variants = WS17_VARIANT_IDS.map(id => describeWs17Descriptor(id));
  return Object.freeze({
    schema: WS17_MODULE_VARIANTS_SCHEMA,
    version: WS17_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS17_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS17_VARIANT_IDS,
    variantCount: variants.length
  });
}

export function ws17RegistrySummary() {
  return Object.freeze({
    id: WS17_MODULE_REGISTRY.id,
    schema: WS17_MODULE_REGISTRY.schema,
    version: WS17_MODULE_REGISTRY.version,
    contractVersion: WS17_MODULE_REGISTRY.contractVersion,
    moduleCount: WS17_MODULE_REGISTRY.modules.length,
    familyCount: WS17_FAMILY_IDS.length,
    foundationCount: WS17_FOUNDATION_IDS.length,
    newVariantCount: WS17_NEW_VARIANT_IDS.length,
    digest: WS17_MODULE_REGISTRY.digest,
    defaultRegistry: describeRegistry(DEFAULT_MODULE_REGISTRY),
    foundationRegistryCount: WS17_FOUNDATION_VARIANT_COUNT,
    newRegistryCount: WS17_NEW_VARIANT_COUNT,
    totalCount: WS17_TOTAL_VARIANT_COUNT,
    totalFamilyCount: WS17_TOTAL_FAMILY_COUNT,
    valid: validateModuleRegistry(WS17_MODULE_REGISTRY).ok
  });
}
