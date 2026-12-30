// WS7 variant catalogue (M2 hub #313, work thread #333).
//
// Deterministic metadata describing the five WS7 variants, their allowed
// classes/bindings, behavior contract and registry digest. Pure ESM; no Node
// built-ins, filesystem, network or callbacks.

import { PRESETS, PRESET_IDS } from '../../../../src/ws2-define/index.mjs';
import {
  describeModuleDescriptor,
  describeRegistry
} from '../ws5-implement/index.mjs';
import {
  WS7_CATALOG_SCHEMA,
  WS7_CATALOG_VERSION,
  WS7_VARIANT_IDS,
  WS7_VARIANTS,
  WS7_BEHAVIOR_CONTRACT,
  WS7_CONTRACT,
  WS7_DEPENDENCIES,
  WS7_WIRING_PATCH,
  WS7_CI_INTEGRATION
} from './contract.mjs';
import {
  WS7_MODULES,
  WS7_MODULE_REGISTRY
} from './variants.mjs';
import { WS7_RENDERER_IDS } from './renderers.mjs';
import { WS7_BREAKPOINTS } from './styles.mjs';

export const WS7_FIXTURE_FILES = Object.freeze({
  fieldnote: 'fixtures/site-spec.ws7.fieldnote.json',
  signal: 'fixtures/site-spec.ws7.signal.json',
  moduleFixtures: 'fixtures/module-fixtures.ws7.json'
});

export function buildVariantCatalog() {
  const modules = WS7_MODULES.map(descriptor => describeModuleDescriptor(descriptor));
  const variants = WS7_VARIANT_IDS.map(id => {
    const meta = WS7_VARIANTS[id];
    const descriptor = modules.find(entry => entry.id === id);
    return Object.freeze({
      id,
      family: meta.family,
      variant: meta.variant,
      kind: meta.kind,
      shellSlot: meta.shellSlot,
      label: meta.label,
      description: meta.description,
      classes: meta.classes,
      bindings: meta.bindings,
      presetSupport: descriptor.presetSupport,
      defaultPage: descriptor.defaultPage,
      order: descriptor.order,
      propSchema: descriptor.propSchema,
      requires: descriptor.requires,
      rendererAvailable: WS7_RENDERER_IDS.includes(id)
    });
  });
  return Object.freeze({
    schema: WS7_CATALOG_SCHEMA,
    version: WS7_CATALOG_VERSION,
    contract: WS7_CONTRACT,
    dependencies: WS7_DEPENDENCIES,
    wiring: Object.freeze({
      patch: WS7_WIRING_PATCH,
      ci: WS7_CI_INTEGRATION
    }),
    registry: describeRegistry(WS7_MODULE_REGISTRY),
    variantIds: WS7_VARIANT_IDS,
    variantCount: variants.length,
    variants: Object.freeze(variants),
    rendererIds: WS7_RENDERER_IDS,
    behavior: WS7_BEHAVIOR_CONTRACT,
    breakpoints: WS7_BREAKPOINTS,
    fixtures: WS7_FIXTURE_FILES,
    presets: Object.freeze(PRESET_IDS.map(id => Object.freeze({
      id,
      name: PRESETS[id].name,
      direction: PRESETS[id].direction,
      defaultColorMode: PRESETS[id].defaultColorMode,
      defaultDensity: PRESETS[id].defaultDensity
    }))),
    scope: Object.freeze({
      only: WS7_VARIANT_IDS,
      sharedFilesEdited: false,
      notice: 'WS7 implements only these five original shell and content variants; WS8 owns its own variants.'
    })
  });
}
