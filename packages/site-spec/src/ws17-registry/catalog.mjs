// WS17 reconciled catalog and manifest builder (M3 hub #313, work thread #361).
//
// Combines the live 35-variant registry, WS6 dependency descriptions, style
// contribution metadata and the WS11 catalog completion matrix into one
// deterministic manifest. Pure ESM.

import {
  canonicalJson,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  describeRegistry,
  validateModuleRegistry
} from '../ws5-implement/index.mjs';
import {
  describeModuleDependencies
} from '../ws6-implement/index.mjs';
import {
  ws11
} from './repository.mjs';

const WS11_APPEARANCE_DIRECTION = ws11.WS11_APPEARANCE_DIRECTION;
const WS11_FOUNDATION_VARIANT_IDS = ws11.WS11_FOUNDATION_VARIANT_IDS;
const WS11_PLANNED_VARIANT_IDS = ws11.WS11_PLANNED_VARIANT_IDS;
const WS11_TOTAL_FAMILY_COUNT = ws11.WS11_TOTAL_FAMILY_COUNT;
const WS11_TOTAL_VARIANT_COUNT = ws11.WS11_TOTAL_VARIANT_COUNT;
const buildCatalogCompletionMatrix = ws11.buildCatalogCompletionMatrix;
import {
  WS17_CATALOG_SCHEMA,
  WS17_CATALOG_VERSION,
  WS17_CONTRACT,
  WS17_DEPENDENCIES,
  WS17_FOUNDATION_VARIANT_COUNT,
  WS17_NEW_VARIANT_COUNT,
  WS17_TOTAL_FAMILY_COUNT,
  WS17_TOTAL_VARIANT_COUNT,
  WS17_WIRING_PATCH,
  WS17_CI_INTEGRATION
} from './contract.mjs';
import {
  WS17_FAMILY_IDS,
  WS17_FOUNDATION_IDS,
  WS17_MODULE_REGISTRY,
  WS17_NEW_VARIANT_IDS,
  WS17_RENDERERS,
  WS17_SOURCE_BY_ID,
  WS17_SOURCE_DESCRIPTOR_BY_ID,
  WS17_VARIANT_IDS,
  describeWs17Descriptor
} from './registry.mjs';
import { getWs17StyleContribution } from './styles.mjs';

function canonicalDescriptor(described) {
  return {
    schema: described.schema,
    descriptorVersion: described.descriptorVersion,
    id: described.id,
    family: described.family,
    variant: described.variant,
    kind: described.kind,
    label: described.label,
    description: described.description,
    version: described.version,
    contractVersion: described.contractVersion,
    propSchema: described.propSchema,
    bindings: [...described.bindings],
    presetSupport: [...described.presetSupport],
    defaultPage: described.defaultPage,
    order: described.order,
    shellSlot: described.shellSlot,
    requires: {
      contentFields: [...(described.requires?.contentFields ?? [])],
      attachment: described.requires?.attachment ?? null,
      assets: described.requires?.assets ?? 'none'
    }
  };
}

function rendererAvailable(id) {
  return typeof WS17_SOURCE_DESCRIPTOR_BY_ID[id] === 'object' &&
    typeof WS17_RENDERERS[id] === 'function';
}

export function buildWs17VariantManifest(moduleId) {
  if (!Object.hasOwn(WS17_SOURCE_BY_ID, moduleId)) return null;
  const source = WS17_SOURCE_BY_ID[moduleId];
  const descriptor = WS17_MODULE_REGISTRY.get(moduleId);
  const described = describeWs17Descriptor(moduleId);
  const style = getWs17StyleContribution(moduleId);
  const descriptorShape = canonicalDescriptor(described);
  return Object.freeze({
    id: described.id,
    family: described.family,
    variant: described.variant,
    kind: described.kind,
    shellSlot: described.shellSlot,
    order: described.order,
    label: described.label,
    description: described.description,
    library: source.library,
    streamId: source.streamId,
    sourceDir: source.sourceDir,
    foundation: source.foundation,
    version: described.version,
    contractVersion: described.contractVersion,
    schemaVersion: descriptor.propSchema.version,
    propsMode: described.propsMode,
    defaultPage: described.defaultPage,
    bindings: Object.freeze([...described.bindings]),
    presetSupport: Object.freeze([...described.presetSupport]),
    requires: Object.freeze({
      contentFields: Object.freeze([...(described.requires?.contentFields ?? [])]),
      attachment: described.requires?.attachment ?? null,
      assets: described.requires?.assets ?? 'none'
    }),
    dependencies: describeModuleDependencies(descriptor),
    propSchema: described.propSchema,
    renderer: Object.freeze({
      id: moduleId,
      available: rendererAvailable(moduleId),
      sourceDir: source.sourceDir
    }),
    style,
    fixtureContract: Object.freeze({
      presets: Object.freeze(['fieldnote', 'signal']),
      appearances: Object.freeze([
        Object.freeze({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' }),
        Object.freeze({ preset: 'signal', colorMode: 'dark', density: 'compact' })
      ]),
      requiredCaseCount: 2
    }),
    descriptorDigest: sha256Hex(canonicalJson(descriptorShape))
  });
}

function buildFamilies(variants) {
  return Object.freeze(WS17_FAMILY_IDS.map(family => {
    const rows = variants.filter(entry => entry.family === family);
    return Object.freeze({
      family,
      direction: WS11_APPEARANCE_DIRECTION.familyDirections[family] ?? null,
      count: rows.length,
      foundationCount: rows.filter(entry => entry.foundation).length,
      newCount: rows.filter(entry => !entry.foundation).length,
      streams: Object.freeze([...new Set(rows.map(entry => entry.streamId))]),
      variants: Object.freeze(rows.map(entry => entry.id))
    });
  }));
}

function buildComparison() {
  const actualIds = [...WS17_VARIANT_IDS].sort();
  const expectedIds = [...WS11_FOUNDATION_VARIANT_IDS, ...WS11_PLANNED_VARIANT_IDS].sort();
  const missing = expectedIds.filter(id => !actualIds.includes(id));
  const extra = actualIds.filter(id => !expectedIds.includes(id));
  const matrix = buildCatalogCompletionMatrix();
  const matrixIds = matrix.rows.map(row => row.id).sort();
  const matrixMissing = matrixIds.filter(id => !actualIds.includes(id));
  const matrixExtra = actualIds.filter(id => !matrixIds.includes(id));
  return Object.freeze({
    expectedCount: WS11_TOTAL_VARIANT_COUNT,
    actualCount: actualIds.length,
    expectedFamilyCount: WS11_TOTAL_FAMILY_COUNT,
    actualFamilyCount: WS17_FAMILY_IDS.length,
    missing: Object.freeze(missing),
    extra: Object.freeze(extra),
    matrixVariantCount: matrix.totalVariants,
    matrixFamilyCount: matrix.totalFamilies,
    matrixMissing: Object.freeze(matrixMissing),
    matrixExtra: Object.freeze(matrixExtra),
    matchesWs11Catalog: missing.length === 0 && extra.length === 0 &&
      matrixMissing.length === 0 && matrixExtra.length === 0 &&
      actualIds.length === WS11_TOTAL_VARIANT_COUNT &&
      WS17_FAMILY_IDS.length === WS11_TOTAL_FAMILY_COUNT,
    foundationIds: WS17_FOUNDATION_IDS,
    newIds: WS17_NEW_VARIANT_IDS
  });
}

export function buildWs17Catalog() {
  const variants = WS17_VARIANT_IDS.map(id => buildWs17VariantManifest(id));
  const families = buildFamilies(variants);
  const streamCounts = {
    M2: variants.filter(entry => entry.streamId === 'M2').length,
    WS12: variants.filter(entry => entry.streamId === 'WS12').length,
    WS13: variants.filter(entry => entry.streamId === 'WS13').length,
    WS14: variants.filter(entry => entry.streamId === 'WS14').length,
    WS15: variants.filter(entry => entry.streamId === 'WS15').length,
    WS16: variants.filter(entry => entry.streamId === 'WS16').length
  };
  const body = {
    schema: WS17_CATALOG_SCHEMA,
    version: WS17_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS17_CONTRACT.schema,
      version: WS17_CONTRACT.version,
      status: WS17_CONTRACT.status,
      requirement: WS17_CONTRACT.requirement
    }),
    dependencies: WS17_DEPENDENCIES,
    registry: Object.freeze({
      ...describeRegistry(WS17_MODULE_REGISTRY),
      valid: validateModuleRegistry(WS17_MODULE_REGISTRY).ok,
      defaultRegistry: describeRegistry(DEFAULT_MODULE_REGISTRY),
      defaultRegistryCount: DEFAULT_MODULE_REGISTRY.modules.length,
      defaultRegistryUntouched: DEFAULT_MODULE_REGISTRY.modules.length === 14 &&
        WS17_NEW_VARIANT_IDS.every(id => !DEFAULT_MODULE_REGISTRY.has(id))
    }),
    variantCount: variants.length,
    variantIds: WS17_VARIANT_IDS,
    variants: Object.freeze(variants),
    familyCount: families.length,
    families,
    familyDirections: WS11_APPEARANCE_DIRECTION.familyDirections,
    counts: Object.freeze({
      total: variants.length,
      foundation: variants.filter(entry => entry.foundation).length,
      newVariants: variants.filter(entry => !entry.foundation).length,
      families: families.length,
      streams: Object.freeze(streamCounts),
      expectedTotal: WS17_TOTAL_VARIANT_COUNT,
      expectedFoundation: WS17_FOUNDATION_VARIANT_COUNT,
      expectedNew: WS17_NEW_VARIANT_COUNT,
      expectedFamilies: WS17_TOTAL_FAMILY_COUNT
    }),
    comparison: buildComparison(),
    wiring: Object.freeze({
      patch: WS17_WIRING_PATCH,
      ci: WS17_CI_INTEGRATION
    }),
    boundaries: WS17_CONTRACT.boundaries
  };
  const catalogDigest = sha256Hex(canonicalJson(body));
  return Object.freeze({
    ...body,
    catalogDigest
  });
}

export function getWs17ManifestEntry(moduleId) {
  if (typeof moduleId !== 'string') return null;
  return buildWs17VariantManifest(moduleId);
}
