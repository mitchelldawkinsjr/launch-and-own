// WS2 module family/variant catalog (hub #313, work thread #317).
//
// Stable IDs use "<family>.<variant>". Variants are presentation choices inside
// a family; typed props, validation and rendering belong to WS3. Modules bind
// only to approved site-spec content fields; they never accept arbitrary HTML,
// JS, CSS classes, URLs or secrets.

import { PAGE_IDS } from './routes-assets.mjs';

export const MODULE_ID_PATTERN = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;
export const MODULE_FAMILY_PATTERN = /^[a-z][a-z0-9-]*$/;

const family = ({ id, label, kind, required = false, maxPerPage = 1, defaultPage, order, bindings, requiresContent = [], variants }) =>
  Object.freeze({
    id,
    label,
    kind,
    required,
    maxPerPage,
    defaultPage,
    order: order ?? null,
    bindings: Object.freeze(bindings),
    requiresContent: Object.freeze(requiresContent),
    variants: Object.freeze(variants.map(variant =>
      Object.freeze({
        id: id + '.' + variant.id,
        family: id,
        variant: variant.id,
        label: variant.label,
        description: variant.description,
        kind,
        required,
        maxPerPage,
        defaultPage,
        order: order ?? null,
        bindings: Object.freeze(bindings),
        requiresContent: Object.freeze(requiresContent)
      })
    ))
  });

export const MODULE_FAMILIES = Object.freeze([
  family({
    id: 'header',
    label: 'Header',
    kind: 'shell',
    required: true,
    defaultPage: 'all',
    order: 'first',
    bindings: ['name'],
    variants: [
      { id: 'bar', label: 'Bar header', description: 'Left-aligned brand with inline navigation.' },
      { id: 'centered', label: 'Centered header', description: 'Centered brand with balanced navigation.' }
    ]
  }),
  family({
    id: 'hero',
    label: 'Hero',
    kind: 'content',
    defaultPage: 'index',
    order: 'first-content',
    bindings: ['name', 'tagline', 'about'],
    variants: [
      { id: 'editorial', label: 'Editorial hero', description: 'Large serif statement with a calm single column.' },
      { id: 'split', label: 'Split hero', description: 'Two-column statement with a concise facts panel.' }
    ]
  }),
  family({
    id: 'services',
    label: 'Services',
    kind: 'content',
    defaultPage: 'index',
    bindings: ['services'],
    requiresContent: ['services'],
    variants: [
      { id: 'stack', label: 'Stacked services', description: 'Numbered list with generous spacing.' },
      { id: 'grid', label: 'Service grid', description: 'Equal-weight card grid.' }
    ]
  }),
  family({
    id: 'about',
    label: 'About',
    kind: 'content',
    defaultPage: 'index',
    bindings: ['name', 'about'],
    variants: [
      { id: 'prose', label: 'Prose about', description: 'Measured single-column narrative.' },
      { id: 'split', label: 'Split about', description: 'Narrative with a short fact list.' }
    ]
  }),
  family({
    id: 'contact',
    label: 'Contact',
    kind: 'content',
    defaultPage: 'index',
    order: 'last-content',
    bindings: ['contactEmail', 'contactForm'],
    variants: [
      { id: 'direct', label: 'Direct contact', description: 'Validated mailto link or safe placeholder.' },
      { id: 'form', label: 'Contact form', description: 'Renders only with a validated attached contactForm.' }
    ]
  }),
  family({
    id: 'cta',
    label: 'Call to action',
    kind: 'content',
    defaultPage: 'index',
    bindings: ['tagline', 'contactEmail'],
    variants: [
      { id: 'inline', label: 'Inline CTA', description: 'Quiet inline prompt inside the page flow.' },
      { id: 'band', label: 'Band CTA', description: 'Full-width inverse band with one action.' }
    ]
  }),
  family({
    id: 'footer',
    label: 'Footer',
    kind: 'shell',
    required: true,
    defaultPage: 'all',
    order: 'last',
    bindings: ['name'],
    variants: [
      { id: 'minimal', label: 'Minimal footer', description: 'Brand line and a single contact link.' },
      { id: 'columns', label: 'Column footer', description: 'Brand plus short navigation columns.' }
    ]
  })
]);

export const MODULE_VARIANTS = Object.freeze(
  MODULE_FAMILIES.flatMap(entry => entry.variants)
);
export const MODULE_VARIANT_INDEX = Object.freeze(
  Object.fromEntries(MODULE_VARIANTS.map(entry => [entry.id, entry]))
);
export const MODULE_IDS = Object.freeze(MODULE_VARIANTS.map(entry => entry.id));
export const MODULE_FAMILY_IDS = Object.freeze(MODULE_FAMILIES.map(entry => entry.id));

export const MODULE_RULES = Object.freeze({
  idPattern: MODULE_ID_PATTERN.source,
  pageIds: PAGE_IDS,
  shellPages: Object.freeze(['all']),
  contentPages: PAGE_IDS,
  defaultPageByKind: Object.freeze({ shell: 'all', content: 'index' }),
  requiredFamilies: Object.freeze(['header', 'footer']),
  requiredPlacement: Object.freeze({ firstFamily: 'header', lastFamily: 'footer' }),
  maxModulesPerSpec: 12,
  maxModulesPerPage: 8,
  maxContentModulesPerPage: 6,
  maxFamilyPerPage: 1,
  heroPosition: 'first-content',
  contactPosition: 'last-content',
  ctaPosition: 'after-hero-before-contact',
  stableIds: true,
  note:
    'Family/variant IDs are stable and versioned. Unknown IDs, unsupported preset variants, ' +
    'duplicate families on one page, wrong shell placement or missing required header/footer ' +
    'are validation errors (see site-spec.mjs).'
});

export function findModuleVariant(id) {
  return MODULE_VARIANT_INDEX[id] ?? null;
}

export function findModuleFamily(id) {
  return MODULE_FAMILIES.find(entry => entry.id === id) ?? null;
}
