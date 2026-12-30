// WS13 deterministic catalogue builder (M3 hub #313, work thread #357).
// Pure ESM: no Node built-ins, network or filesystem.

import {
  WS13_ACCESSIBILITY_CONTRACT,
  WS13_CI_INTEGRATION,
  WS13_CONTRACT,
  WS13_DEPENDENCIES,
  WS13_MODULE_IDS,
  WS13_MODULE_VARIANTS_SCHEMA,
  WS13_MODULE_VARIANTS_VERSION,
  WS13_SCHEMA,
  WS13_VERSION,
  WS13_WIRING_PATCH
} from './contract.mjs';
import {
  WS13_REGISTRY_ID,
  buildWs13VariantCatalog,
  ws13RegistrySummary
} from './descriptors.mjs';
import {
  WS13_DEFAULT_RENDERER_IDS,
  WS13_RENDERER_IDS
} from './renderers.mjs';
import { WS13_VALIDATION_SCHEMA, WS13_VALIDATION_VERSION } from './validation.mjs';
import { describeWs13Styles } from './styles.mjs';

export const WS13_CATALOG_SCHEMA = 'launch-and-own/ws13-catalog';
export const WS13_CATALOG_VERSION = 1;

export function buildWs13Catalog() {
  const variantCatalog = buildWs13VariantCatalog();
  const styles = describeWs13Styles();
  const variants = variantCatalog.variants.map(variant => Object.freeze({
    ...variant,
    rendererAvailable: WS13_RENDERER_IDS.includes(variant.id),
    accessibility: Object.freeze(WS13_CONTRACT.variants.find(entry => entry.id === variant.id)),
    styles: Object.freeze({
      scoped: true,
      tokensOnly: true,
      markers: styles.markers[variant.id]
    })
  }));
  return Object.freeze({
    schema: WS13_CATALOG_SCHEMA,
    version: WS13_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS13_SCHEMA,
      version: WS13_VERSION,
      status: WS13_CONTRACT.status,
      requirement: WS13_CONTRACT.requirement
    }),
    dependencies: WS13_DEPENDENCIES,
    registry: Object.freeze({
      id: WS13_REGISTRY_ID,
      ...ws13RegistrySummary()
    }),
    variantsSchema: Object.freeze({
      schema: WS13_MODULE_VARIANTS_SCHEMA,
      version: WS13_MODULE_VARIANTS_VERSION,
      validatorSchema: WS13_VALIDATION_SCHEMA,
      validatorVersion: WS13_VALIDATION_VERSION
    }),
    variants: Object.freeze(variants),
    variantIds: WS13_MODULE_IDS,
    variantCount: variants.length,
    renderers: Object.freeze({
      ws13Ids: WS13_RENDERER_IDS,
      defaultIds: WS13_DEFAULT_RENDERER_IDS
    }),
    styles: describeWs13Styles(),
    accessibility: WS13_ACCESSIBILITY_CONTRACT,
    fixtures: WS13_CONTRACT.fixtures,
    wiring: Object.freeze({
      patch: WS13_WIRING_PATCH,
      ci: WS13_CI_INTEGRATION
    }),
    boundaries: WS13_CONTRACT.boundaries
  });
}
