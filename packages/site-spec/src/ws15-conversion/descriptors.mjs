// WS15 typed descriptors and explicit registry extension (M3 hub #313, work
// thread #359).
//
// The four original conversion variants register through the WS5 descriptor
// and registry API. They are accepted only by WS15_MODULE_REGISTRY; the
// built-in registry stays frozen at the 14 WS2/WS3 variants. A shadow registry
// with the same identities but empty prop schemas lets the WS5 validator check
// all structural/page/order/route/instance/link rules while WS15 validates the
// closed module-level props itself. Pure ESM.

import {
  DEFAULT_MODULE_REGISTRY,
  defineModuleDescriptor,
  extendModuleRegistry,
  BUILT_IN_MODULES,
  textField,
  textArrayField,
  booleanField,
  objectListField,
  listRegisteredModules,
  describeModuleDescriptor,
  describeRegistry,
  validateSchemaValue
} from '../ws5-implement/index.mjs';
import {
  WS15_SCHEMA,
  WS15_VERSION,
  WS15_MODULE_IDS,
  WS15_MODULE_VARIANTS_SCHEMA,
  WS15_MODULE_VARIANTS_VERSION
} from './contract.mjs';

export const WS15_REGISTRY_ID = 'launch-and-own/default-registry+ws15';

const PRESET_SUPPORT = Object.freeze(['fieldnote', 'signal']);
const NO_REQUIRES = Object.freeze({ contentFields: [], attachment: null, assets: 'none' });

export const WS15_FIELD_SCHEMAS = Object.freeze({
  'testimonials.carousel': Object.freeze({
    heading: textField({
      maxChars: 120,
      defaultValue: 'What people say',
      description: 'Visible section heading.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 8,
      itemCodePrefix: 'testimonial',
      description: 'Ordered testimonials with attribution. At least one complete quote is required.',
      fields: {
        quote: textField({ required: true, maxChars: 500 }),
        attribution: textField({ required: true, maxChars: 80 }),
        context: textField({ allowEmpty: true, maxChars: 100 })
      }
    })
  }),
  'cta.split': Object.freeze({
    eyebrow: textField({
      maxChars: 40,
      allowEmpty: true,
      description: 'Optional short eyebrow above the split call-to-action heading.'
    }),
    heading: textField({
      maxChars: 120,
      allowEmpty: true,
      description: 'Optional split call-to-action heading; falls back to the validated tagline or business name.'
    }),
    description: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional supporting copy; omitted when blank.'
    }),
    actionLabel: textField({
      maxChars: 60,
      defaultValue: 'Get in touch',
      description: 'Visible label for the validated contact destination action.'
    })
  }),
  'pricing.plan-grid': Object.freeze({
    heading: textField({
      maxChars: 120,
      defaultValue: 'Plans and pricing',
      description: 'Visible section heading.'
    }),
    intro: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional introduction shown above the plans.'
    }),
    notice: textField({
      maxChars: 300,
      allowEmpty: true,
      description: 'Optional visible pricing notice shown above the plans.'
    }),
    plans: objectListField({
      required: true,
      minItems: 1,
      maxItems: 4,
      itemCodePrefix: 'plan',
      description: 'One to four pricing plans with required price, billing period, features and terms.',
      fields: {
        name: textField({ required: true, maxChars: 60 }),
        price: textField({ required: true, maxChars: 40 }),
        billingPeriod: textField({ required: true, maxChars: 40 }),
        description: textField({ allowEmpty: true, maxChars: 200 }),
        terms: textField({ required: true, maxChars: 200 }),
        features: textArrayField({
          required: true,
          minItems: 1,
          maxItems: 8,
          itemMinChars: 1,
          itemMaxChars: 100,
          itemCodePrefix: 'feature'
        }),
        featured: booleanField({}),
        actionLabel: textField({ allowEmpty: true, maxChars: 60 })
      }
    })
  }),
  'contact.split-form': Object.freeze({
    heading: textField({
      maxChars: 120,
      allowEmpty: true,
      description: 'Optional split contact heading; falls back to the validated business name.'
    }),
    intro: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional introduction shown beside the contact panel.'
    }),
    note: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional reply or availability note; omitted when blank.'
    }),
    submitLabel: textField({
      maxChars: 60,
      defaultValue: 'Send message',
      description: 'Visible submit label used only when an approved contact adapter renders the form.'
    })
  })
});

const BINDINGS = Object.freeze({
  'testimonials.carousel': Object.freeze(['heading', 'items']),
  'cta.split': Object.freeze(['eyebrow', 'heading', 'description', 'actionLabel', 'contactEmail']),
  'pricing.plan-grid': Object.freeze(['heading', 'intro', 'notice', 'plans', 'contactEmail']),
  'contact.split-form': Object.freeze(['heading', 'intro', 'note', 'submitLabel', 'name', 'contactEmail'])
});

const DESCRIPTOR_METADATA = Object.freeze({
  'testimonials.carousel': Object.freeze({
    label: 'Manual testimonial carousel',
    description: 'Keyboard-operable manual testimonial carousel with visible attribution and no autoplay.',
    order: null
  }),
  'cta.split': Object.freeze({
    label: 'Split call to action',
    description: 'Two-column call-to-action with copy and one validated contact destination.',
    order: 'after-hero-before-contact'
  }),
  'pricing.plan-grid': Object.freeze({
    label: 'Pricing plan grid',
    description: 'Responsive plan grid with verbatim price, billing period, features and terms.',
    order: null
  }),
  'contact.split-form': Object.freeze({
    label: 'Split contact form',
    description: 'Split contact panel that renders a form only with a declared approved adapter.',
    order: 'last-content'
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
    fields: WS15_FIELD_SCHEMAS[moduleId],
    bindings: [...BINDINGS[moduleId]],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: meta.order,
    requires: { ...NO_REQUIRES, contentFields: [] }
  };
}

export const WS15_MODULE_DESCRIPTORS = Object.freeze(
  WS15_MODULE_IDS.map(moduleId => defineModuleDescriptor(descriptorInput(moduleId)))
);

export const WS15_MODULE_REGISTRY = extendModuleRegistry(
  DEFAULT_MODULE_REGISTRY,
  WS15_MODULE_DESCRIPTORS,
  { id: WS15_REGISTRY_ID }
);
export const WS15_REGISTRY = WS15_MODULE_REGISTRY;

// Shadow descriptors with the same identity/order/preset/requires surface but
// no fields, used only for the WS5 structural pass. WS15 validates real props
// against WS15_MODULE_REGISTRY's descriptor schemas immediately afterwards.
const WS5_COMPAT_DESCRIPTORS = Object.freeze(WS15_MODULE_IDS.map(moduleId => {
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
    order: meta.order,
    requires: { ...NO_REQUIRES, contentFields: [] }
  });
}));

export const WS5_COMPAT_REGISTRY = extendModuleRegistry(
  DEFAULT_MODULE_REGISTRY,
  WS5_COMPAT_DESCRIPTORS,
  { id: WS15_REGISTRY_ID + '+ws5-compat' }
);

export function getWs15Descriptor(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS15_FIELD_SCHEMAS, moduleId)
    ? WS15_MODULE_REGISTRY.get(moduleId)
    : null;
}

export function isWs15ModuleId(moduleId) {
  return typeof moduleId === 'string' && WS15_MODULE_IDS.includes(moduleId);
}

export function validateWs15ModuleProps(moduleId, props, {
  path = 'props',
  context = {}
} = {}) {
  const descriptor = getWs15Descriptor(moduleId);
  if (!descriptor) {
    return Object.freeze({
      ok: false,
      moduleId: typeof moduleId === 'string' ? moduleId : null,
      schemaVersion: null,
      values: Object.freeze({}),
      errors: Object.freeze([Object.freeze({
        code: 'unknown_ws15_module_id',
        path,
        message: 'Unknown WS15 module id'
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

export function buildWs15VariantCatalog() {
  const descriptors = listRegisteredModules(WS15_MODULE_REGISTRY).filter(entry => isWs15ModuleId(entry.id));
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
    schema: WS15_MODULE_VARIANTS_SCHEMA,
    version: WS15_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS15_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS15_MODULE_IDS,
    variantCount: variants.length
  });
}

export function ws15RegistrySummary() {
  return Object.freeze({
    base: describeRegistry(DEFAULT_MODULE_REGISTRY),
    extended: describeRegistry(WS15_MODULE_REGISTRY),
    addedModuleIds: WS15_MODULE_IDS
  });
}

export const WS15_REGISTRY_DESCRIPTOR = Object.freeze({
  schema: WS15_SCHEMA,
  version: WS15_VERSION,
  id: WS15_REGISTRY_ID,
  base: DEFAULT_MODULE_REGISTRY.id,
  builtins: BUILT_IN_MODULES.length,
  added: WS15_MODULE_DESCRIPTORS.length
});
