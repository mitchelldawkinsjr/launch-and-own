// WS9 deterministic catalog builder (M2 hub #313, work thread #335).
// Pure ESM: no Node built-ins, filesystem, network or callbacks.

import {
  WS9_ACCESSIBILITY_CONTRACT,
  WS9_CI_INTEGRATION,
  WS9_COMPOSITION_RULES,
  WS9_CONTRACT,
  WS9_DEPENDENCIES,
  WS9_PROOF_POLICY,
  WS9_SCHEMA,
  WS9_SUPPORTED_MODULE_IDS,
  WS9_VERSION,
  WS9_VIEWPORTS,
  WS9_WIRING_PATCH
} from './contract.mjs';
import {
  WS9_REGISTRY_ID,
  buildWs9VariantCatalog,
  ws9RegistrySummary
} from './descriptors.mjs';
import { buildModuleExamples } from './module-examples.mjs';
import { WS9_RENDERER_IDS, WS9_RENDERERS } from './renderers.mjs';

export const WS9_CATALOG_SCHEMA = 'launch-and-own/ws9-catalog';
export const WS9_CATALOG_VERSION = 1;

export function buildWs9Catalog() {
  const variantCatalog = buildWs9VariantCatalog();
  const variants = variantCatalog.variants.map(variant => Object.freeze({
    ...variant,
    rendererAvailable: WS9_RENDERER_IDS.includes(variant.id) && typeof WS9_RENDERERS[variant.id] === 'function'
  }));
  const examples = buildModuleExamples();
  return Object.freeze({
    schema: WS9_CATALOG_SCHEMA,
    version: WS9_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS9_SCHEMA,
      version: WS9_VERSION,
      status: WS9_CONTRACT.status,
      requirement: WS9_CONTRACT.requirement
    }),
    dependencies: WS9_DEPENDENCIES,
    registry: Object.freeze({
      id: WS9_REGISTRY_ID,
      ...ws9RegistrySummary()
    }),
    variants: Object.freeze(variants),
    variantIds: WS9_SUPPORTED_MODULE_IDS,
    variantCount: variants.length,
    renderers: Object.freeze({
      ids: WS9_RENDERER_IDS,
      count: WS9_RENDERER_IDS.length
    }),
    compositionRules: WS9_COMPOSITION_RULES,
    accessibility: WS9_ACCESSIBILITY_CONTRACT,
    viewports: WS9_VIEWPORTS,
    proofPolicy: WS9_PROOF_POLICY,
    fixtures: WS9_CONTRACT.fixtures,
    moduleExamples: Object.freeze({
      schema: examples.schema,
      version: examples.version,
      variantCount: examples.variantCount,
      variantIds: examples.variantIds,
      notes: examples.notes
    }),
    wiring: Object.freeze({
      patch: WS9_WIRING_PATCH,
      ci: WS9_CI_INTEGRATION
    }),
    boundaries: WS9_CONTRACT.boundaries
  });
}
