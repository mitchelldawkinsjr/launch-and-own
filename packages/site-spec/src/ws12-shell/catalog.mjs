// WS12 deterministic catalogue builder (M3 hub #313, work thread #356).
// Pure ESM: no Node built-ins, network or filesystem.

import { PRESETS, PRESET_IDS } from '../../../../src/ws2-define/index.mjs';
import {
  WS12_CATALOG_SCHEMA,
  WS12_CATALOG_VERSION,
  WS12_VARIANT_IDS,
  WS12_VARIANTS,
  WS12_BEHAVIOR_CONTRACT,
  WS12_ACCESSIBILITY_CONTRACT,
  WS12_CONTRACT,
  WS12_DEPENDENCIES,
  WS12_WIRING_PATCH,
  WS12_CI_INTEGRATION,
  WS12_VALIDATION_SCHEMA,
  WS12_VALIDATION_VERSION
} from './contract.mjs';
import {
  WS12_MODULE_REGISTRY,
  buildWs12VariantCatalog,
  ws12RegistrySummary
} from './descriptors.mjs';
import { WS12_RENDERER_IDS } from './renderers.mjs';
import { WS12_BREAKPOINTS } from './styles.mjs';

export const WS12_FIXTURE_FILES = Object.freeze({
  fieldnote: 'fixtures/site-spec.ws12.fieldnote.json',
  signal: 'fixtures/site-spec.ws12.signal.json',
  moduleFixtures: 'fixtures/module-fixtures.ws12.json'
});

export function buildWs12Catalog() {
  const variantCatalog = buildWs12VariantCatalog();
  const variants = variantCatalog.variants.map(variant => {
    const meta = WS12_VARIANTS[variant.id];
    return Object.freeze({
      ...variant,
      shellSlot: meta.shellSlot,
      classes: meta.classes,
      propsMode: meta.propsMode,
      mediaStrategy: meta.mediaStrategy,
      rendererAvailable: WS12_RENDERER_IDS.includes(variant.id)
    });
  });
  return Object.freeze({
    schema: WS12_CATALOG_SCHEMA,
    version: WS12_CATALOG_VERSION,
    contract: Object.freeze({
      schema: WS12_CONTRACT.schema,
      version: WS12_CONTRACT.version,
      status: WS12_CONTRACT.status,
      requirement: WS12_CONTRACT.requirement
    }),
    dependencies: WS12_DEPENDENCIES,
    registry: Object.freeze({
      ...ws12RegistrySummary()
    }),
    variantsSchema: Object.freeze({
      schema: 'launch-and-own/ws12-module-variants',
      version: 1,
      validatorSchema: WS12_VALIDATION_SCHEMA,
      validatorVersion: WS12_VALIDATION_VERSION
    }),
    variants: Object.freeze(variants),
    variantIds: WS12_VARIANT_IDS,
    variantCount: variants.length,
    rendererIds: WS12_RENDERER_IDS,
    behavior: WS12_BEHAVIOR_CONTRACT,
    accessibility: WS12_ACCESSIBILITY_CONTRACT,
    breakpoints: WS12_BREAKPOINTS,
    fixtures: WS12_FIXTURE_FILES,
    wiring: Object.freeze({
      patch: WS12_WIRING_PATCH,
      ci: WS12_CI_INTEGRATION
    }),
    presets: Object.freeze(PRESET_IDS.map(id => Object.freeze({
      id,
      name: PRESETS[id].name,
      direction: PRESETS[id].direction,
      defaultColorMode: PRESETS[id].defaultColorMode,
      defaultDensity: PRESETS[id].defaultDensity
    }))),
    scope: Object.freeze({
      only: WS12_VARIANT_IDS,
      sharedFilesEdited: false,
      notice: 'WS12 implements only these five original shell and hero variants; other streams own their own variants.'
    })
  });
}

export const buildVariantCatalog = buildWs12Catalog;
export const WS12_MODULE_REGISTRY_REF = WS12_MODULE_REGISTRY;
