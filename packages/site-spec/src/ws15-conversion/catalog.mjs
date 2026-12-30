// WS15 deterministic catalogue builder (M3 hub #313, work thread #359).
// Pure ESM: no Node built-ins, network or filesystem.

import {
  WS15_ACCESSIBILITY_CONTRACT,
  WS15_CI_INTEGRATION,
  WS15_CONTACT_ADAPTER_POLICY,
  WS15_CONTRACT,
  WS15_DEPENDENCIES,
  WS15_MODULE_IDS,
  WS15_MODULE_VARIANTS_SCHEMA,
  WS15_MODULE_VARIANTS_VERSION,
  WS15_SCHEMA,
  WS15_VERSION,
  WS15_WIRING_PATCH
} from './contract.mjs';
import {
  WS15_REGISTRY_ID,
  buildWs15VariantCatalog,
  ws15RegistrySummary
} from './descriptors.mjs';
import {
  WS15_DEFAULT_RENDERER_IDS,
  WS15_RENDERER_IDS
} from './renderers.mjs';
import { WS15_VALIDATION_SCHEMA, WS15_VALIDATION_VERSION } from './validation.mjs';

export const WS15_CATALOG_SCHEMA = 'launch-and-own/ws15-catalog';
export const WS15_CATALOG_VERSION = 1;

export function buildWs15Catalog() {
  const variantCatalog = buildWs15VariantCatalog();
  const variants = variantCatalog.variants.map(variant => Object.freeze({
    ...variant,
    rendererAvailable: WS15_RENDERER_IDS.includes(variant.id),
    accessibility: Object.freeze(WS15_CONTRACT.variants.find(entry => entry.id === variant.id))
  }));
  return Object.freeze({
    schema: WS15_CATALOG_SCHEMA,
    version: WS15_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS15_SCHEMA,
      version: WS15_VERSION,
      status: WS15_CONTRACT.status,
      requirement: WS15_CONTRACT.requirement,
      contactAdapter: WS15_CONTACT_ADAPTER_POLICY
    }),
    dependencies: WS15_DEPENDENCIES,
    registry: Object.freeze({
      id: WS15_REGISTRY_ID,
      ...ws15RegistrySummary()
    }),
    variantsSchema: Object.freeze({
      schema: WS15_MODULE_VARIANTS_SCHEMA,
      version: WS15_MODULE_VARIANTS_VERSION,
      validatorSchema: WS15_VALIDATION_SCHEMA,
      validatorVersion: WS15_VALIDATION_VERSION
    }),
    variants: Object.freeze(variants),
    variantIds: WS15_MODULE_IDS,
    variantCount: variants.length,
    renderers: Object.freeze({
      ws15Ids: WS15_RENDERER_IDS,
      defaultIds: WS15_DEFAULT_RENDERER_IDS
    }),
    accessibility: WS15_ACCESSIBILITY_CONTRACT,
    fixtures: WS15_CONTRACT.fixtures,
    wiring: Object.freeze({
      patch: WS15_WIRING_PATCH,
      ci: WS15_CI_INTEGRATION
    }),
    boundaries: WS15_CONTRACT.boundaries
  });
}
