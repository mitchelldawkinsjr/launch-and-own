// WS16 deterministic catalogue builder (M2 hub #313, work thread #334).
// Pure ESM: no Node built-ins, network or filesystem.

import {
  WS16_ACCESSIBILITY_CONTRACT,
  WS16_CI_INTEGRATION,
  WS16_CONTRACT,
  WS16_DEPENDENCIES,
  WS16_MODULE_IDS,
  WS16_MODULE_VARIANTS_SCHEMA,
  WS16_MODULE_VARIANTS_VERSION,
  WS16_SCHEMA,
  WS16_VERSION,
  WS16_WIRING_PATCH
} from './contract.mjs';
import {
  WS16_REGISTRY_ID,
  buildWs16VariantCatalog,
  ws16RegistrySummary
} from './descriptors.mjs';
import {
  WS16_DEFAULT_RENDERER_IDS,
  WS16_RENDERER_IDS
} from './renderers.mjs';
import { WS16_STYLE_CONTRIBUTIONS, WS16_STYLE_CONTRACT } from './styles.mjs';
import { WS16_VALIDATION_SCHEMA, WS16_VALIDATION_VERSION } from './validation.mjs';

export const WS16_CATALOG_SCHEMA = 'launch-and-own/ws16-catalog';
export const WS16_CATALOG_VERSION = 1;

export function buildWs16Catalog() {
  const variantCatalog = buildWs16VariantCatalog();
  const variants = variantCatalog.variants.map(variant => Object.freeze({
    ...variant,
    rendererAvailable: WS16_RENDERER_IDS.includes(variant.id),
    styleContribution: Object.freeze(WS16_STYLE_CONTRIBUTIONS[variant.id] ?? null),
    accessibility: Object.freeze(WS16_CONTRACT.variants.find(entry => entry.id === variant.id))
  }));
  return Object.freeze({
    schema: WS16_CATALOG_SCHEMA,
    version: WS16_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS16_SCHEMA,
      version: WS16_VERSION,
      status: WS16_CONTRACT.status,
      requirement: WS16_CONTRACT.requirement
    }),
    dependencies: WS16_DEPENDENCIES,
    registry: Object.freeze({
      id: WS16_REGISTRY_ID,
      ...ws16RegistrySummary()
    }),
    variantsSchema: Object.freeze({
      schema: WS16_MODULE_VARIANTS_SCHEMA,
      version: WS16_MODULE_VARIANTS_VERSION,
      validatorSchema: WS16_VALIDATION_SCHEMA,
      validatorVersion: WS16_VALIDATION_VERSION
    }),
    variants: Object.freeze(variants),
    variantIds: WS16_MODULE_IDS,
    variantCount: variants.length,
    renderers: Object.freeze({
      ws16Ids: WS16_RENDERER_IDS,
      defaultIds: WS16_DEFAULT_RENDERER_IDS
    }),
    styles: Object.freeze({
      contract: WS16_STYLE_CONTRACT,
      variantIds: Object.freeze(Object.keys(WS16_STYLE_CONTRIBUTIONS))
    }),
    accessibility: WS16_ACCESSIBILITY_CONTRACT,
    fixtures: WS16_CONTRACT.fixtures,
    wiring: Object.freeze({
      patch: WS16_WIRING_PATCH,
      ci: WS16_CI_INTEGRATION
    }),
    boundaries: WS16_CONTRACT.boundaries
  });
}
