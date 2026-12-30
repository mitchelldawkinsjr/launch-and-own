// WS8 deterministic catalogue builder (M2 hub #313, work thread #334).
// Pure ESM: no Node built-ins, network or filesystem.

import {
  WS8_ACCESSIBILITY_CONTRACT,
  WS8_CI_INTEGRATION,
  WS8_CONTRACT,
  WS8_DEPENDENCIES,
  WS8_MODULE_IDS,
  WS8_MODULE_VARIANTS_SCHEMA,
  WS8_MODULE_VARIANTS_VERSION,
  WS8_SCHEMA,
  WS8_VERSION,
  WS8_WIRING_PATCH
} from './contract.mjs';
import {
  WS8_REGISTRY_ID,
  buildWs8VariantCatalog,
  ws8RegistrySummary
} from './descriptors.mjs';
import {
  WS8_DEFAULT_RENDERER_IDS,
  WS8_RENDERER_IDS
} from './renderers.mjs';
import { WS8_VALIDATION_SCHEMA, WS8_VALIDATION_VERSION } from './validation.mjs';

export const WS8_CATALOG_SCHEMA = 'launch-and-own/ws8-catalog';
export const WS8_CATALOG_VERSION = 1;

export function buildWs8Catalog() {
  const variantCatalog = buildWs8VariantCatalog();
  const variants = variantCatalog.variants.map(variant => Object.freeze({
    ...variant,
    rendererAvailable: WS8_RENDERER_IDS.includes(variant.id),
    accessibility: Object.freeze(WS8_CONTRACT.variants.find(entry => entry.id === variant.id))
  }));
  return Object.freeze({
    schema: WS8_CATALOG_SCHEMA,
    version: WS8_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS8_SCHEMA,
      version: WS8_VERSION,
      status: WS8_CONTRACT.status,
      requirement: WS8_CONTRACT.requirement
    }),
    dependencies: WS8_DEPENDENCIES,
    registry: Object.freeze({
      id: WS8_REGISTRY_ID,
      ...ws8RegistrySummary()
    }),
    variantsSchema: Object.freeze({
      schema: WS8_MODULE_VARIANTS_SCHEMA,
      version: WS8_MODULE_VARIANTS_VERSION,
      validatorSchema: WS8_VALIDATION_SCHEMA,
      validatorVersion: WS8_VALIDATION_VERSION
    }),
    variants: Object.freeze(variants),
    variantIds: WS8_MODULE_IDS,
    variantCount: variants.length,
    renderers: Object.freeze({
      ws8Ids: WS8_RENDERER_IDS,
      defaultIds: WS8_DEFAULT_RENDERER_IDS
    }),
    accessibility: WS8_ACCESSIBILITY_CONTRACT,
    fixtures: WS8_CONTRACT.fixtures,
    wiring: Object.freeze({
      patch: WS8_WIRING_PATCH,
      ci: WS8_CI_INTEGRATION
    }),
    boundaries: WS8_CONTRACT.boundaries
  });
}
