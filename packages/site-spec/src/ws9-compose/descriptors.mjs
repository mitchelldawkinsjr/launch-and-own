// WS9 combined descriptor registry and catalogue helpers (M2 hub #313, work
// thread #335).
//
// Creates one explicit registry from the five reviewed WS7 descriptors and the
// five reviewed WS8 descriptors. It never mutates the frozen base/WS7/WS8
// registries and accepts only these ten original variants. Pure ESM.

import {
  createModuleRegistry,
  describeModuleDescriptor,
  describeRegistry,
  listRegisteredModules
} from '../ws5-implement/index.mjs';
import {
  WS7_MODULES,
  WS7_VARIANT_IDS,
  WS7_VARIANTS
} from '../ws7-implement/index.mjs';
import {
  WS8_MODULE_DESCRIPTORS,
  WS8_MODULE_IDS,
  WS8_VARIANT_NOTES
} from '../ws8-implement/index.mjs';
import {
  WS9_MODULE_VARIANTS_SCHEMA,
  WS9_MODULE_VARIANTS_VERSION,
  WS9_SUPPORTED_MODULE_IDS,
  WS9_SUPPORTED_MODULE_SET
} from './contract.mjs';

export const WS9_REGISTRY_ID = 'launch-and-own/ws9-compose-registry';

export const WS9_MODULE_DESCRIPTORS = Object.freeze([
  ...WS7_MODULES,
  ...WS8_MODULE_DESCRIPTORS
]);

export const WS9_MODULE_REGISTRY = createModuleRegistry([...WS9_MODULE_DESCRIPTORS], {
  id: WS9_REGISTRY_ID
});

export const WS9_REGISTRY = WS9_MODULE_REGISTRY;

export const WS9_LIBRARY_BY_ID = Object.freeze(Object.fromEntries([
  ...WS7_VARIANT_IDS.map(id => [id, 'ws7']),
  ...WS8_MODULE_IDS.map(id => [id, 'ws8'])
]));

export function isWs9SupportedModuleId(moduleId) {
  return typeof moduleId === 'string' && WS9_SUPPORTED_MODULE_SET.has(moduleId);
}

export function getWs9Descriptor(moduleId) {
  return isWs9SupportedModuleId(moduleId) ? WS9_MODULE_REGISTRY.get(moduleId) : null;
}

function descriptorSummary(descriptor) {
  const described = describeModuleDescriptor(descriptor);
  const library = WS9_LIBRARY_BY_ID[described.id] ?? null;
  const note = library === 'ws8'
    ? WS8_VARIANT_NOTES[described.id]
    : WS7_VARIANTS[described.id];
  return Object.freeze({
    id: described.id,
    library,
    family: described.family,
    variant: described.variant,
    kind: described.kind,
    shellSlot: described.shellSlot,
    label: described.label,
    description: described.description,
    version: described.version,
    contractVersion: described.contractVersion,
    defaultPage: described.defaultPage,
    order: described.order,
    presetSupport: described.presetSupport,
    bindings: described.bindings,
    requires: described.requires,
    propSchema: described.propSchema,
    role: note?.role ?? described.description,
    bindingsNote: note?.accessibleControls ?? null
  });
}

export function buildWs9VariantCatalog() {
  const modules = listRegisteredModules(WS9_MODULE_REGISTRY)
    .filter(descriptor => WS9_SUPPORTED_MODULE_SET.has(descriptor.id));
  const variants = modules.map(descriptorSummary);
  return Object.freeze({
    schema: WS9_MODULE_VARIANTS_SCHEMA,
    version: WS9_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS9_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS9_SUPPORTED_MODULE_IDS,
    variantCount: variants.length
  });
}

export function ws9RegistrySummary() {
  return Object.freeze({
    id: WS9_MODULE_REGISTRY.id,
    supportedModuleIds: WS9_SUPPORTED_MODULE_IDS,
    supportedCount: WS9_SUPPORTED_MODULE_IDS.length,
    modules: listRegisteredModules(WS9_MODULE_REGISTRY).map(descriptor => Object.freeze({
      id: descriptor.id,
      kind: descriptor.kind,
      family: descriptor.family,
      defaultPage: descriptor.defaultPage,
      order: descriptor.order
    })),
    baseRegistryUntouched: true,
    ws7RegistryUntouched: true,
    ws8RegistryUntouched: true
  });
}
