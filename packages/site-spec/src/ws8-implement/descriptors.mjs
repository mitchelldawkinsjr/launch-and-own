// WS8 typed descriptors and explicit registry extension (M2 hub #313, work
// thread #334).
//
// The five original content variants register through the WS5 descriptor and
// registry API. They are accepted only by WS8_MODULE_REGISTRY; the built-in
// registry stays frozen at the 14 WS2/WS3 variants. A shadow registry with the
// same identities but empty prop schemas lets the WS5 validator check all
// structural/page/order/route/instance/link rules while WS8 validates the
// closed module-level props itself. Pure ESM.

import {
  DEFAULT_MODULE_REGISTRY,
  defineModuleDescriptor,
  extendModuleRegistry,
  BUILT_IN_MODULES,
  textField,
  objectListField,
  listRegisteredModules,
  describeModuleDescriptor,
  describeRegistry,
  validateSchemaValue
} from '../ws5-implement/index.mjs';
import {
  WS8_SCHEMA,
  WS8_VERSION,
  WS8_MODULE_IDS,
  WS8_MODULE_VARIANTS_SCHEMA,
  WS8_MODULE_VARIANTS_VERSION
} from './contract.mjs';

export const WS8_REGISTRY_ID = 'launch-and-own/default-registry+ws8';

const PRESET_SUPPORT = Object.freeze(['fieldnote', 'signal']);
const NO_REQUIRES = Object.freeze({ contentFields: [], attachment: null, assets: 'none' });

export const WS8_FIELD_SCHEMAS = Object.freeze({
  'cta.banner': Object.freeze({
    heading: textField({
      maxChars: 120,
      allowEmpty: true,
      description: 'Optional banner heading; falls back to the validated tagline or business name.'
    }),
    description: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional short supporting copy; omitted when blank.'
    }),
    actionLabel: textField({
      maxChars: 60,
      defaultValue: 'Get in touch',
      description: 'Visible label for the validated primary action link.'
    })
  }),
  'faq.accordion': Object.freeze({
    heading: textField({
      maxChars: 120,
      defaultValue: 'Frequently asked questions',
      description: 'Visible section heading.'
    }),
    intro: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional short introduction shown above the questions.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 8,
      itemCodePrefix: 'faq_item',
      description: 'Ordered question/answer items. At least one item is required.',
      fields: {
        question: textField({ required: true, maxChars: 140 }),
        answer: textField({ required: true, maxChars: 600 })
      }
    })
  }),
  'testimonials.quote-grid': Object.freeze({
    heading: textField({
      maxChars: 120,
      defaultValue: 'What people say',
      description: 'Visible section heading.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 6,
      itemCodePrefix: 'testimonial',
      description: 'Validated quotes with attribution. At least one quote is required.',
      fields: {
        quote: textField({ required: true, maxChars: 500 }),
        attribution: textField({ required: true, maxChars: 80 }),
        context: textField({ allowEmpty: true, maxChars: 100 })
      }
    })
  }),
  'gallery.grid': Object.freeze({
    heading: textField({
      maxChars: 120,
      defaultValue: 'Gallery',
      description: 'Visible section heading.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 6,
      itemCodePrefix: 'gallery_item',
      description: 'Validated CSS-only visual frames. Each item requires accessible alt text.',
      fields: {
        alt: textField({ required: true, maxChars: 120 }),
        label: textField({ allowEmpty: true, maxChars: 60 }),
        caption: textField({ allowEmpty: true, maxChars: 200 })
      }
    })
  }),
  'contact.contact-details': Object.freeze({
    heading: textField({
      maxChars: 120,
      defaultValue: 'Contact details',
      description: 'Visible section heading.'
    }),
    note: textField({
      maxChars: 260,
      allowEmpty: true,
      description: 'Optional reply/availability note; omitted when blank.'
    })
  })
});

const BINDINGS = Object.freeze({
  'cta.banner': Object.freeze(['heading', 'description', 'actionLabel', 'tagline', 'contactEmail']),
  'faq.accordion': Object.freeze(['heading', 'intro', 'items', 'contactEmail']),
  'testimonials.quote-grid': Object.freeze(['heading', 'items']),
  'gallery.grid': Object.freeze(['heading', 'items']),
  'contact.contact-details': Object.freeze(['heading', 'note', 'name', 'contactEmail'])
});

const DESCRIPTOR_METADATA = Object.freeze({
  'cta.banner': Object.freeze({
    label: 'Banner CTA',
    description: 'Full-width inverse call-to-action band with one validated action.',
    order: 'after-hero-before-contact'
  }),
  'faq.accordion': Object.freeze({
    label: 'FAQ accordion',
    description: 'Always-visible question and answer disclosure stack with accessible headings.',
    order: null
  }),
  'testimonials.quote-grid': Object.freeze({
    label: 'Testimonial quote grid',
    description: 'Responsive grid of attributed quotes with no fabricated content.',
    order: null
  }),
  'gallery.grid': Object.freeze({
    label: 'Gallery grid',
    description: 'Responsive grid of CSS-only local visual frames with accessible alt text.',
    order: null
  }),
  'contact.contact-details': Object.freeze({
    label: 'Contact details',
    description: 'Contact details panel with validated business name and public contact link.',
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
    fields: WS8_FIELD_SCHEMAS[moduleId],
    bindings: [...BINDINGS[moduleId]],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: meta.order,
    requires: { ...NO_REQUIRES, contentFields: [] }
  };
}

export const WS8_MODULE_DESCRIPTORS = Object.freeze(
  WS8_MODULE_IDS.map(moduleId => defineModuleDescriptor(descriptorInput(moduleId)))
);

export const WS8_MODULE_REGISTRY = extendModuleRegistry(
  DEFAULT_MODULE_REGISTRY,
  WS8_MODULE_DESCRIPTORS,
  { id: WS8_REGISTRY_ID }
);
export const WS8_REGISTRY = WS8_MODULE_REGISTRY;

// Shadow descriptors with the same identity/order/preset/requires surface but
// no fields, used only for the WS5 structural pass. WS8 validates real props
// against WS8_MODULE_REGISTRY's descriptor schemas immediately afterwards.
const WS5_COMPAT_DESCRIPTORS = Object.freeze(WS8_MODULE_IDS.map(moduleId => {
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
  { id: WS8_REGISTRY_ID + '+ws5-compat' }
);

export function getWs8Descriptor(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS8_FIELD_SCHEMAS, moduleId)
    ? WS8_MODULE_REGISTRY.get(moduleId)
    : null;
}

export function isWs8ModuleId(moduleId) {
  return typeof moduleId === 'string' && WS8_MODULE_IDS.includes(moduleId);
}

export function validateWs8ModuleProps(moduleId, props, {
  path = 'props',
  context = {}
} = {}) {
  const descriptor = getWs8Descriptor(moduleId);
  if (!descriptor) {
    return Object.freeze({
      ok: false,
      moduleId: typeof moduleId === 'string' ? moduleId : null,
      schemaVersion: null,
      values: Object.freeze({}),
      errors: Object.freeze([Object.freeze({
        code: 'unknown_ws8_module_id',
        path,
        message: 'Unknown WS8 module id'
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

export function buildWs8VariantCatalog() {
  const descriptors = listRegisteredModules(WS8_MODULE_REGISTRY).filter(entry => isWs8ModuleId(entry.id));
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
    schema: WS8_MODULE_VARIANTS_SCHEMA,
    version: WS8_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS8_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS8_MODULE_IDS,
    variantCount: variants.length
  });
}

export function ws8RegistrySummary() {
  return Object.freeze({
    base: describeRegistry(DEFAULT_MODULE_REGISTRY),
    extended: describeRegistry(WS8_MODULE_REGISTRY),
    addedModuleIds: WS8_MODULE_IDS
  });
}

export const WS8_REGISTRY_DESCRIPTOR = Object.freeze({
  schema: WS8_SCHEMA,
  version: WS8_VERSION,
  id: WS8_REGISTRY_ID,
  base: DEFAULT_MODULE_REGISTRY.id,
  builtins: BUILT_IN_MODULES.length,
  added: WS8_MODULE_DESCRIPTORS.length
});
