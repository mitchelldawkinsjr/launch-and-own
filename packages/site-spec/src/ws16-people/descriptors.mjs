// WS16 typed descriptors and explicit registry extension (M3 hub #313, work
// thread #360).
//
// The five people/editorial variants register through the WS5 descriptor and
// registry API. They are accepted only by WS16_MODULE_REGISTRY; the built-in
// registry stays frozen at the 14 WS2/WS3 variants. A shadow registry with the
// same identities but empty prop schemas lets the WS5 validator check all
// structural/page/order/route/instance/link rules while WS16 validates the
// closed module-level props (including internal link semantics) itself. Pure
// ESM.

import {
  DEFAULT_MODULE_REGISTRY,
  defineModuleDescriptor,
  extendModuleRegistry,
  BUILT_IN_MODULES,
  textField,
  textArrayField,
  enumField,
  objectListField,
  listRegisteredModules,
  describeModuleDescriptor,
  describeRegistry,
  validateSchemaValue,
  validateInternalLink,
  makeError
} from '../ws5-implement/index.mjs';
import {
  WS16_MEDIA_RIGHTS_VALUES,
  WS16_MODULE_IDS,
  WS16_MODULE_VARIANTS_SCHEMA,
  WS16_MODULE_VARIANTS_VERSION
} from './contract.mjs';

export const WS16_REGISTRY_ID = 'launch-and-own/default-registry+ws16';

const PRESET_SUPPORT = Object.freeze(['fieldnote', 'signal']);
const NO_REQUIRES = Object.freeze({ contentFields: [], attachment: null, assets: 'none' });

function mediaAttributionField() {
  return textField({
    allowEmpty: true,
    maxChars: 80,
    description: 'Optional supplied media attribution/credit text rendered as the CSS-only frame caption; omitted when blank.'
  });
}

function mediaRightsField() {
  return enumField({
    values: [...WS16_MEDIA_RIGHTS_VALUES],
    defaultValue: 'owned',
    description: 'Explicit media rights metadata for the CSS-only local frame. Defaults to owned for generated local frames.'
  });
}

export const WS16_FIELD_SCHEMAS = Object.freeze({
  'team.people-grid': Object.freeze({
    heading: textField({
      allowEmpty: true,
      maxChars: 120,
      description: 'Optional section heading; falls back to the validated default People.'
    }),
    intro: textField({
      allowEmpty: true,
      maxChars: 260,
      description: 'Optional short introduction shown above the people grid.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 8,
      itemCodePrefix: 'person',
      description: 'Typed 1-8 person collection with name, role, optional bio, required portrait alt and media attribution/rights metadata.',
      fields: {
        name: textField({ required: true, maxChars: 80 }),
        role: textField({ required: true, maxChars: 80 }),
        bio: textField({ allowEmpty: true, maxChars: 260 }),
        alt: textField({ required: true, maxChars: 120 }),
        attribution: mediaAttributionField(),
        rights: mediaRightsField()
      }
    })
  }),
  'team.featured-person': Object.freeze({
    heading: textField({
      allowEmpty: true,
      maxChars: 120,
      description: 'Optional section heading; falls back to the validated default Featured person.'
    }),
    name: textField({ required: true, maxChars: 80 }),
    role: textField({ required: true, maxChars: 80 }),
    bio: textField({ required: true, maxChars: 500 }),
    alt: textField({ required: true, maxChars: 120 }),
    highlights: textArrayField({
      required: false,
      minItems: 0,
      maxItems: 4,
      itemMinChars: 1,
      itemMaxChars: 120,
      description: 'Optional 0-4 highlight items; omitted cleanly when empty.'
    }),
    attribution: mediaAttributionField(),
    rights: mediaRightsField()
  }),
  'blog.article-grid': Object.freeze({
    heading: textField({
      allowEmpty: true,
      maxChars: 120,
      description: 'Optional section heading; falls back to the validated default Articles.'
    }),
    intro: textField({
      allowEmpty: true,
      maxChars: 260,
      description: 'Optional short introduction shown above the article grid.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 9,
      itemCodePrefix: 'article',
      description: 'Typed 1-9 article collection with summary, required media alt/attribution, metadata and optional validated internal link.',
      fields: {
        title: textField({ required: true, maxChars: 120 }),
        summary: textField({ required: true, maxChars: 260 }),
        date: textField({ allowEmpty: true, maxChars: 40 }),
        category: textField({ allowEmpty: true, maxChars: 60 }),
        readTime: textField({ allowEmpty: true, maxChars: 40 }),
        alt: textField({ required: true, maxChars: 120 }),
        href: textField({
          allowEmpty: true,
          maxChars: 120,
          description: 'Optional internal route or fragment destination; validated with WS5 validateInternalLink.'
        }),
        linkLabel: textField({ allowEmpty: true, maxChars: 80 }),
        attribution: mediaAttributionField(),
        rights: mediaRightsField()
      }
    })
  }),
  'blog.article-list': Object.freeze({
    heading: textField({
      allowEmpty: true,
      maxChars: 120,
      description: 'Optional section heading; falls back to the validated default Articles.'
    }),
    items: objectListField({
      required: true,
      minItems: 1,
      maxItems: 9,
      itemCodePrefix: 'article_entry',
      description: 'Typed 1-9 editorial article entries without media frames, with metadata and optional validated internal link.',
      fields: {
        title: textField({ required: true, maxChars: 120 }),
        summary: textField({ required: true, maxChars: 260 }),
        date: textField({ allowEmpty: true, maxChars: 40 }),
        category: textField({ allowEmpty: true, maxChars: 60 }),
        author: textField({ allowEmpty: true, maxChars: 80 }),
        href: textField({
          allowEmpty: true,
          maxChars: 120,
          description: 'Optional internal route or fragment destination; validated with WS5 validateInternalLink.'
        }),
        linkLabel: textField({ allowEmpty: true, maxChars: 80 })
      }
    })
  }),
  'page-introduction.breadcrumb-banner': Object.freeze({
    eyebrow: textField({
      allowEmpty: true,
      maxChars: 60,
      description: 'Optional eyebrow text above the page heading.'
    }),
    heading: textField({
      allowEmpty: true,
      maxChars: 120,
      description: 'Optional page heading; falls back to the validated page metadata heading.'
    }),
    intro: textField({
      allowEmpty: true,
      maxChars: 260,
      description: 'Optional page introduction copy.'
    }),
    bannerLabel: textField({
      allowEmpty: true,
      maxChars: 60,
      description: 'Optional CSS-only local visual panel label; renders only when bannerAlt is supplied.'
    }),
    bannerAlt: textField({
      allowEmpty: true,
      maxChars: 120,
      description: 'Optional CSS-only local visual panel accessible alt text; required to render a banner frame.'
    })
  })
});

const BINDINGS = Object.freeze({
  'team.people-grid': Object.freeze(['heading', 'intro', 'items']),
  'team.featured-person': Object.freeze(['heading', 'name', 'role', 'bio', 'alt', 'highlights', 'attribution', 'rights']),
  'blog.article-grid': Object.freeze(['heading', 'intro', 'items']),
  'blog.article-list': Object.freeze(['heading', 'items']),
  'page-introduction.breadcrumb-banner': Object.freeze(['eyebrow', 'heading', 'intro', 'bannerLabel', 'bannerAlt'])
});

const DESCRIPTOR_METADATA = Object.freeze({
  'team.people-grid': Object.freeze({
    label: 'People grid',
    description: 'Responsive team grid with CSS-only local portrait frames, names, roles, optional bios and media attribution.',
    order: null
  }),
  'team.featured-person': Object.freeze({
    label: 'Featured person',
    description: 'Single featured person profile with split CSS-only portrait frame, prose bio and optional highlights.',
    order: null
  }),
  'blog.article-grid': Object.freeze({
    label: 'Article grid',
    description: 'Responsive article card grid with CSS-only media frames, attribution, metadata and validated internal links.',
    order: null
  }),
  'blog.article-list': Object.freeze({
    label: 'Editorial article list',
    description: 'Vertical editorial article list with metadata rows and validated internal link semantics, no media frames.',
    order: null
  }),
  'page-introduction.breadcrumb-banner': Object.freeze({
    label: 'Breadcrumb banner introduction',
    description: 'Page introduction banner with emitted-route breadcrumb trail, coordinated page heading and optional CSS-only panel.',
    order: null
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
    fields: WS16_FIELD_SCHEMAS[moduleId],
    bindings: [...BINDINGS[moduleId]],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: meta.order,
    requires: { ...NO_REQUIRES, contentFields: [] }
  };
}

export const WS16_MODULE_DESCRIPTORS = Object.freeze(
  WS16_MODULE_IDS.map(moduleId => defineModuleDescriptor(descriptorInput(moduleId)))
);

export const WS16_MODULE_REGISTRY = extendModuleRegistry(
  DEFAULT_MODULE_REGISTRY,
  WS16_MODULE_DESCRIPTORS,
  { id: WS16_REGISTRY_ID }
);
export const WS16_REGISTRY = WS16_MODULE_REGISTRY;

// Shadow descriptors with the same identity/order/preset/requires surface but
// no fields, used only for the WS5 structural pass. WS16 validates real props
// against WS16_MODULE_REGISTRY's descriptor schemas immediately afterwards.
const WS5_COMPAT_DESCRIPTORS = Object.freeze(WS16_MODULE_IDS.map(moduleId => {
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
  { id: WS16_REGISTRY_ID + '+ws5-compat' }
);

export function getWs16Descriptor(moduleId) {
  return typeof moduleId === 'string' && Object.hasOwn(WS16_FIELD_SCHEMAS, moduleId)
    ? WS16_MODULE_REGISTRY.get(moduleId)
    : null;
}

export function isWs16ModuleId(moduleId) {
  return typeof moduleId === 'string' && WS16_MODULE_IDS.includes(moduleId);
}

// Validate optional article entry hrefs as deterministic internal route or
// fragment semantics. External URLs, schemes, asset paths, query strings and
// arbitrary fragments are refused. Fragment anchor existence is checked again
// during composition against the derived instance plan.
function validateModuleLinks(moduleId, values, {
  path,
  context
}) {
  const errors = [];
  if (moduleId !== 'blog.article-grid' && moduleId !== 'blog.article-list') {
    return errors;
  }
  const items = Array.isArray(values.items) ? values.items : [];
  const layout = typeof context.layout === 'string' ? context.layout : 'multi-page';
  const page = typeof context.page === 'string' ? context.page : 'index';
  items.forEach((item, index) => {
    const href = item.href;
    if (typeof href !== 'string' || href.length === 0) return;
    const checked = validateInternalLink(href, {
      layout,
      currentPage: page,
      requireAnchor: false,
      allowMailto: false,
      context: {
        path: path + '.items[' + index + '].href',
        field: 'href',
        page: context.page ?? null,
        moduleIndex: context.moduleIndex ?? null,
        moduleId
      }
    });
    if (!checked.ok) {
      for (const entry of checked.errors) errors.push(entry);
      return;
    }
    if (checked.kind !== 'route' && checked.kind !== 'fragment') {
      errors.push(makeError({
        code: 'unsupported_link_kind',
        message: 'Article href must be a validated internal route or fragment destination',
        path: path + '.items[' + index + '].href',
        field: 'href',
        page: context.page ?? null,
        moduleIndex: context.moduleIndex ?? null,
        moduleId
      }));
    }
  });
  return errors;
}

export function validateWs16ModuleProps(moduleId, props, {
  path = 'props',
  context = {}
} = {}) {
  const descriptor = getWs16Descriptor(moduleId);
  if (!descriptor) {
    return Object.freeze({
      ok: false,
      moduleId: typeof moduleId === 'string' ? moduleId : null,
      schemaVersion: null,
      values: Object.freeze({}),
      errors: Object.freeze([Object.freeze({
        code: 'unknown_ws16_module_id',
        path,
        message: 'Unknown WS16 module id'
      })])
    });
  }
  const checked = validateSchemaValue(descriptor.propSchema, props, { path, context });
  const linkErrors = checked.ok
    ? validateModuleLinks(moduleId, checked.values, { path, context })
    : [];
  const errors = Object.freeze([...checked.errors, ...linkErrors]);
  return Object.freeze({
    ok: errors.length === 0,
    moduleId,
    schemaVersion: checked.schemaVersion,
    values: checked.values,
    errors
  });
}

export function buildWs16VariantCatalog() {
  const descriptors = listRegisteredModules(WS16_MODULE_REGISTRY).filter(entry => isWs16ModuleId(entry.id));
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
    schema: WS16_MODULE_VARIANTS_SCHEMA,
    version: WS16_MODULE_VARIANTS_VERSION,
    registry: describeRegistry(WS16_MODULE_REGISTRY),
    variants: Object.freeze(variants),
    variantIds: WS16_MODULE_IDS,
    variantCount: variants.length
  });
}

export function ws16RegistrySummary() {
  return Object.freeze({
    base: describeRegistry(DEFAULT_MODULE_REGISTRY),
    extended: describeRegistry(WS16_MODULE_REGISTRY),
    addedModuleIds: WS16_MODULE_IDS
  });
}

export const WS16_REGISTRY_DESCRIPTOR = Object.freeze({
  schema: 'launch-and-own/ws16-people',
  version: 1,
  id: WS16_REGISTRY_ID,
  base: DEFAULT_MODULE_REGISTRY.id,
  builtins: BUILT_IN_MODULES.length,
  added: WS16_MODULE_DESCRIPTORS.length
});
