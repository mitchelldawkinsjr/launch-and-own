// WS18 machine-readable industry preset catalog (M4 hub #313).
//
// Pure deterministic data combining the four industry presets with the shared
// WS17 35-variant catalog identity and the frozen accessibility/asset/demo
// policies. No Node built-ins, filesystem reads, network or callbacks.

import {
  WS17_FAMILY_IDS,
  WS17_MODULE_REGISTRY,
  WS17_VARIANT_IDS
} from '../ws17-registry/index.mjs';
import {
  WS18_ACCESSIBILITY_CONTRACT,
  WS18_ASSET_POLICY,
  WS18_CATALOG_SCHEMA,
  WS18_CATALOG_VERSION,
  WS18_COMPOSITION_RULES,
  WS18_CONTRACT,
  WS18_DEMO_DATA_POLICY,
  WS18_INDUSTRY_IDS,
  WS18_INDUSTRY_PRESETS
} from './contract.mjs';

export function buildWs18Catalog() {
  const body = {
    schema: WS18_CATALOG_SCHEMA,
    version: WS18_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS18_CONTRACT.schema,
      version: WS18_CONTRACT.version,
      status: WS18_CONTRACT.status,
      requirement: WS18_CONTRACT.requirement
    }),
    industryIds: WS18_INDUSTRY_IDS,
    industryCount: WS18_INDUSTRY_PRESETS.length,
    presets: WS18_INDUSTRY_PRESETS,
    sharedCatalog: Object.freeze({
      id: WS17_MODULE_REGISTRY.id,
      variantCount: WS17_VARIANT_IDS.length,
      familyCount: WS17_FAMILY_IDS.length,
      variantIds: WS17_VARIANT_IDS,
      familyIds: WS17_FAMILY_IDS,
      reusedByReference: true
    }),
    compositionRules: WS18_COMPOSITION_RULES,
    accessibility: WS18_ACCESSIBILITY_CONTRACT,
    assetPolicy: WS18_ASSET_POLICY,
    demoDataPolicy: WS18_DEMO_DATA_POLICY
  };
  return Object.freeze(body);
}
