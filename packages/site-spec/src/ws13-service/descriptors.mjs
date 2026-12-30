// WS13 typed descriptors and explicit registry extension (M3 hub #313, work
// thread #357).
//
// The five original service/story variants register through the WS5
// descriptor and registry APIs. They are accepted only by WS13_MODULE_REGISTRY;
// the built-in registry stays frozen at the 14 WS2/WS3 variants. A shadow
// registry with identical identities/requirements but empty prop fields lets
// WS5 validate structural/page/order/route/instance/link rules while WS13
// validates closed props (spec-bound or module-props) itself. Pure ESM.

import {
  DEFAULT_MODULE_REGISTRY,
  defineModuleDescriptor,
  extendModuleRegistry,
  BUILT_IN_MODULES,
  textField,
  textArrayField,
  objectListField,
  listRegisteredModules,
  describeModuleDescriptor,
  describeRegistry,
  validateSchemaValue
} from '../ws5-implement/index.mjs';
import {
  WS13_SCHEMA,
  WS13_VERSION,
  WS13_MODULE_IDS,
  WS13_MODULE_VARIANTS_SCHEMA,
  WS13_MODULE_VARIANTS_VERSION,
  WS13_PROPS_MODES
} from './contract.mjs';

export const WS13_REGISTRY_ID = 'launch-and-own/default-registry+ws13';

const PRESET_SUPPORT = Object.freeze(['fieldnote', 'signal']);
const NO_ATTACHMENT = Object.freeze({ attachment: null, assets: 'none' });

const NAME_SPEC_FIELD = () => textField({
  required: true,
  minChars: 1,
  maxChars: 80,
  source: 'spec.name',
  description: 'Public business name bound from spec.name.'
});

const ABOUT_SPEC_FIELD = () => textField({
  allowEmpty: true,
  maxChars: 650,
  source: 'spec.about',
  description: 'Optional public about copy bound from spec.about.'
});

const SERVICES_SPEC_FIELD = () => textArrayField({
  required: true,
  minItems: 1,
  maxItems: 6,
  itemMinChars: 1,
  itemMaxChars: 85,
  itemCodePrefix: 'service',
  source: 'spec.services',
  description: 'One to six validated public service names bound from spec.services.'
});

export const WS13_FIELD_SCHEMAS = Object.freeze({
  'about.editorial': Object.freeze({
    name: NAME_SPEC_FIELD(),
    about: ABOUT_SPEC_FIELD()
  }),
  'services.image-grid': Object.freeze({
    services: SERVICES_SPEC_FIELD()
  }),
  'services.list': Object.freeze({
    services: SERVICES_SPEC_FIELD()
  }),
  'features.card-grid': Object.freeze({
    heading: textField({
      maxChars: 120,
      allowEmpty: true,
      description: 'Optional section heading; falls back to a neutral Features label.'
    }),
    intro: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional short introduction above the feature cards; omitted when blank.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 6,
      itemCodePrefix: 'feature',
      description: 'One to six closed typed feature items with title and description.',
      fields: {
        eyebrow: textField({ allowEmpty: true, maxChars: 40 }),
        title: textField({ required: true, minChars: 1, maxChars: 80 }),
        description: textField({ required: true, minChars: 1, maxChars: 240 })
      }
    })
  }),
  'features.alternating': Object.freeze({
    heading: textField({
      maxChars: 120,
      allowEmpty: true,
      description: 'Optional section heading; falls back to a neutral Features label.'
    }),
    intro: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional short introduction above the alternating feature rows; omitted when blank.'
    }),
    items: objectListField({
      required: true,
      minItems: 2,
      maxItems: 6,
      itemCodePrefix: 'feature_row',
      description: 'Two to six closed typed feature rows each with required local media alt text.',
      fields: {
        eyebrow: textField({ allowEmpty: true, maxChars: 40 }),
        title: textField({ required: true, minChars: 1, maxChars: 80 }),
        description: textField({ required: true, minChars: 1, maxChars: 240 }),
        alt: textField({ required: true, minChars: 1, maxChars: 120 })
      }
    })
  })
});

const BINDINGS = Object.freeze({
  'about.editorial': Object.freeze(['name', 'about']),
  'services.image-grid': Object.freeze(['services']),
  'services.list': Object.freeze(['services']),
  'features.card-grid': Object.freeze(['heading', 'intro', 'items']),
  'features.alternating': Object.freeze(['heading', 'intro', 'items'])
});

const CONTENT_FIELDS = Object.freeze({
  'about.editorial': Object.freeze([]),
  'services.image-grid': Object.freeze(['services']),
  'services.list': Object.freeze(['services']),
  'features.card-grid': Object.freeze([]),
  'features.alternating': Object.freeze([])
});

const DESCRIPTOR_METADATA = Object.freeze({
  'about.editorial': Object.freeze({
    label: 'Editorial about',
    description: 'Magazine-style about spread with measured prose, quiet rules and a slim local CSS-only editorial rail.'
  }),
  'services.image-grid': Object.freeze({
    label: 'Image grid services',
    description: 'Responsive service cards pairing each validated service with a CSS-only local frame and numbered badge.'
  }),
  'services.list': Object.freeze({
    label: 'Editorial service list',
    description: 'Numbered editorial service rows with wide rules and generous spacing, distinct from grids.'
  }),
  'features.card-grid': Object.freeze({
    label: 'Feature card grid',
    description: 'Uniform feature cards with optional eyebrow, title and description from typed repeatable items.'
  }),
  'features.alternating': Object.freeze({
    label: 'Alternating feature rows',
    description: 'Zebra rows pairing typed feature copy with CSS-only local media frames on alternating desktop sides.'
  })
});

function descriptorInput(moduleId) {
  const [family, variant] = moduleId.split('.');
  const meta = DESCRIPTOR_METADATA[moduleId];
  return {
    id: moduleId,
    family,
    variant,
    kind: 'content',
    label: meta.label,
    description: meta.description,
    version: 1,
    contractVersion: 1,
    schemaVersion: 1,
    fields: WS13_FIELD_SCHEMAS[moduleId],
    bindings: [...BINDINGS[moduleId]],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: null,
    shellSlot: null,
    requires: {
      contentFields: [...CONTENT_FIELDS[moduleId]],
      ...NO_ATTACHMENT
    }
  };
}

export const WS13_MODULE_DESCRIPTORS = Object.freeze(
  WS13_MODULE_IDS.map(moduleId => defineModuleDescriptor(descriptorInput(moduleId)))
);

export const WS13_MODULE_REGISTRY = extendModuleRegistry(
  DEFAULT_MODULE_REGISTRY,
  WS13_MODULE_DESCRIPTORS,
  { id: WS13_REGISTRY_ID }
);
export const WS13_REGISTRY = WS13_MODULE_REGISTRY;

const WS5_COMPAT_DESCRIPTORS = Object.freeze(WS13_MODULE_IDS.map(moduleId => {
  const [family, variant] = moduleId.split('.');
  const meta = DESCRIPTOR_METADATA[moduleId];
  return defineModuleDescriptor({
    id: moduleId,
    family,
    variant,
    kind: 'content',
    label: meta.label,
    description: meta.description,
    version: 1,
    contractVersion: 1,
    schemaVersion: 1,
    fields: {},
    bindings: [],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: null,
    shellSlot: null,
    requires: {
      contentFields: [...CONTENT_FIELDS[moduleId]],
      ...NO_ATTACHMENT
    }
  });
}));

export const WS5_COMPAT_REGISTRY = extendModuleRegistry(
  DEFAULT_MODULE_REGISTRY,
  WS5_COMPAT_DESCRIPTORS,
  { id: WS13_REGISTRY_ID + '+ws5-compat' }
);

export function getWs13Descriptor(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS13_FIELD_SCHEMAS, moduleId)
    ? WS13_MODULE_REGISTRY.get(moduleId)
    : null;
}

export function getWs13PropsMode(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS13_PROPS_MODES, moduleId)
    ? WS13_PROPS_MODES[moduleId]
    : null;
}

export function validateWs13ModuleProps(moduleId, props, {
  path = 'props',
  context = {}
} = {}) {
  const descriptor = getWs13Descriptor(moduleId);
  if (!descriptor) {
    return Object.freeze({
      ok: false,
      moduleId: typeof moduleId === 'string' ? moduleId : null,
      schemaVersion: null,
      values: Object.freeze({}),
      errors: Object.freeze([Object.freeze({
        code: 'unknown_ws13_module_id',
        path,
        message: 'Unknown WS13 module id'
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

export function buildWs13VariantCatalog() {
  const descriptors = listRegisteredModules(WS13_MODULE_REGISTRY)
    .filter(entry => WS13_MODULE_IDS.includes(entry.id));
  const variants = descriptors.map(descriptor => {
    const described = describeModuleDescriptor(descriptor);
    return Object.freeze({
      id: described.id,
      family: described.family,
      variant: described.variant,
      kind: described.kind,
      label: described.label,
      description: described.description,
      propsMode: WS13_PROPS_MODES[described.id],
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
    schema: WS13_MODULE_VARIANTS_SCHEMA,
    version: WS13_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS13_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS13_MODULE_IDS,
    variantCount: variants.length
  });
}

export function ws13RegistrySummary() {
  return Object.freeze({
    base: describeRegistry(DEFAULT_MODULE_REGISTRY),
    extended: describeRegistry(WS13_MODULE_REGISTRY),
    addedModuleIds: WS13_MODULE_IDS
  });
}

export const WS13_REGISTRY_DESCRIPTOR = Object.freeze({
  schema: WS13_SCHEMA,
  version: WS13_VERSION,
  id: WS13_REGISTRY_ID,
  base: DEFAULT_MODULE_REGISTRY.id,
  builtins: BUILT_IN_MODULES.length,
  added: WS13_MODULE_DESCRIPTORS.length
});
