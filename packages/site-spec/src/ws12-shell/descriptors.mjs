// WS12 typed descriptors and explicit registry (M3 hub #313, work thread #356).
//
// Registers exactly the five WS12 shell/hero variants through the frozen WS5
// descriptor and registry APIs. Spec-bound variants reuse WS5 source-bound
// fields; hero.slider uses a closed objectList prop schema validated by WS5
// validateSchemaValue. The frozen 14-module default registry stays untouched.
// Pure ESM.

import { LEGACY_DEFAULTS } from '../../../../src/ws2-define/index.mjs';
import {
  createModuleRegistry,
  defineModuleDescriptor,
  listRegisteredModules,
  describeModuleDescriptor,
  describeRegistry,
  textField,
  objectListField,
  validateSchemaValue
} from '../ws5-implement/index.mjs';
import {
  WS12_SCHEMA,
  WS12_VERSION,
  WS12_MODULE_VARIANTS_SCHEMA,
  WS12_MODULE_VARIANTS_VERSION,
  WS12_VARIANT_IDS,
  WS12_VARIANTS
} from './contract.mjs';

export const WS12_REGISTRY_ID = 'launch-and-own/ws12-shell-registry';

const PRESET_SUPPORT = Object.freeze(['fieldnote', 'signal']);
const NO_REQUIRES = Object.freeze({ contentFields: [], attachment: null, assets: 'none' });

const NAME_FIELD = () => textField({
  required: true,
  minChars: 1,
  maxChars: 80,
  source: 'spec.name',
  description: 'Public business name bound from spec.name.'
});

const TAGLINE_FIELD = () => textField({
  required: false,
  maxChars: 140,
  allowEmpty: true,
  defaultValue: LEGACY_DEFAULTS.tagline,
  source: 'spec.tagline',
  description: 'Short public tagline bound from spec.tagline with the legacy default.'
});

const ABOUT_FIELD = () => textField({
  required: false,
  maxChars: 650,
  allowEmpty: true,
  defaultValue: LEGACY_DEFAULTS.about,
  source: 'spec.about',
  description: 'Public about copy bound from spec.about with the legacy default.'
});

export const WS12_FIELD_SCHEMAS = Object.freeze({
  'navigation.centered': Object.freeze({ name: NAME_FIELD() }),
  'navigation.overlay': Object.freeze({ name: NAME_FIELD() }),
  'footer.multi-column': Object.freeze({ name: NAME_FIELD() }),
  'hero.centered': Object.freeze({
    name: NAME_FIELD(),
    tagline: TAGLINE_FIELD(),
    about: ABOUT_FIELD()
  }),
  'hero.slider': Object.freeze({
    heading: textField({
      maxChars: 120,
      allowEmpty: true,
      description: 'Optional h1 heading; falls back to the first slide title when blank.'
    }),
    intro: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional short introduction shown above the slide track; omitted when blank.'
    }),
    slides: objectListField({
      required: true,
      minItems: 2,
      maxItems: 4,
      itemCodePrefix: 'slide',
      description: 'Two to four manual hero slides. Every slide requires title, body and accessible alt text.',
      fields: {
        title: textField({ required: true, minChars: 1, maxChars: 100 }),
        body: textField({ required: true, minChars: 1, maxChars: 260 }),
        alt: textField({ required: true, minChars: 1, maxChars: 120 })
      }
    })
  })
});

export const WS12_MODULE_DESCRIPTORS = Object.freeze(WS12_VARIANT_IDS.map(id => {
  const meta = WS12_VARIANTS[id];
  return defineModuleDescriptor({
    id,
    family: meta.family,
    variant: meta.variant,
    kind: meta.kind,
    label: meta.label,
    description: meta.description,
    version: 1,
    contractVersion: 1,
    schemaVersion: 1,
    fields: WS12_FIELD_SCHEMAS[id],
    bindings: [...meta.bindings],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: meta.kind === 'shell' ? 'all' : 'index',
    order: meta.order,
    ...(meta.shellSlot ? { shellSlot: meta.shellSlot } : {}),
    requires: { ...NO_REQUIRES, contentFields: [...meta.requiredContentFields] }
  });
}));

export const WS12_MODULE_REGISTRY = createModuleRegistry(WS12_MODULE_DESCRIPTORS, {
  id: WS12_REGISTRY_ID
});

// Shadow descriptors with the same identity/order/preset/requires surface but
// empty fields, used only for the WS5 structural pass. WS12 validates real
// props immediately afterwards and merges them into the validation result.
const WS12_COMPAT_DESCRIPTORS = Object.freeze(WS12_VARIANT_IDS.map(id => {
  const meta = WS12_VARIANTS[id];
  return defineModuleDescriptor({
    id,
    family: meta.family,
    variant: meta.variant,
    kind: meta.kind,
    label: meta.label,
    description: meta.description,
    version: 1,
    contractVersion: 1,
    schemaVersion: 1,
    fields: {},
    bindings: [],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: meta.kind === 'shell' ? 'all' : 'index',
    order: meta.order,
    ...(meta.shellSlot ? { shellSlot: meta.shellSlot } : {}),
    requires: { ...NO_REQUIRES, contentFields: [...meta.requiredContentFields] }
  });
}));

export const WS12_COMPAT_REGISTRY = createModuleRegistry(WS12_COMPAT_DESCRIPTORS, {
  id: WS12_REGISTRY_ID + '+ws5-compat'
});

export function getWs12Descriptor(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS12_VARIANTS, moduleId)
    ? WS12_MODULE_REGISTRY.get(moduleId)
    : null;
}

export function isWs12ModuleId(moduleId) {
  return typeof moduleId === 'string' && WS12_VARIANT_IDS.includes(moduleId);
}

export function validateWs12ModuleProps(moduleId, props, {
  path = 'props',
  context = {}
} = {}) {
  const descriptor = getWs12Descriptor(moduleId);
  if (!descriptor) {
    return Object.freeze({
      ok: false,
      moduleId: typeof moduleId === 'string' ? moduleId : null,
      schemaVersion: null,
      values: Object.freeze({}),
      errors: Object.freeze([Object.freeze({
        code: 'unknown_ws12_module_id',
        path,
        message: 'Unknown WS12 module id'
      })])
    });
  }
  const checked = validateSchemaValue(descriptor.propSchema, props, { path, context });
  return Object.freeze({
    ok: checked.ok,
    moduleId,
    schemaVersion: checked.schemaVersion,
    values: checked.values,
    errors: checked.errors
  });
}

export function buildWs12VariantCatalog() {
  const descriptors = listRegisteredModules(WS12_MODULE_REGISTRY).filter(entry => isWs12ModuleId(entry.id));
  const variants = descriptors.map(descriptor => {
    const described = describeModuleDescriptor(descriptor);
    return Object.freeze({
      id: described.id,
      family: described.family,
      variant: described.variant,
      kind: described.kind,
      label: described.label,
      description: described.description,
      version: described.version,
      contractVersion: described.contractVersion,
      defaultPage: described.defaultPage,
      order: described.order,
      shellSlot: described.shellSlot,
      presetSupport: described.presetSupport,
      bindings: described.bindings,
      requires: described.requires,
      propSchema: described.propSchema
    });
  });
  return Object.freeze({
    schema: WS12_MODULE_VARIANTS_SCHEMA,
    version: WS12_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS12_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS12_VARIANT_IDS,
    variantCount: variants.length
  });
}

export function ws12RegistrySummary() {
  return Object.freeze({
    id: WS12_REGISTRY_ID,
    moduleIds: WS12_VARIANT_IDS,
    moduleCount: WS12_VARIANT_IDS.length,
    digest: WS12_MODULE_REGISTRY.digest
  });
}

export const WS12_REGISTRY_DESCRIPTOR = Object.freeze({
  schema: WS12_SCHEMA,
  version: WS12_VERSION,
  id: WS12_REGISTRY_ID,
  base: 'frozen-default-registry-unchanged',
  added: WS12_MODULE_DESCRIPTORS.length
});
