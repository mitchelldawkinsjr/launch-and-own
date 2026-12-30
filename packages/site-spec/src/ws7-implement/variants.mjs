// WS7 variant descriptors and registry (M2 hub #313, work thread #333).
//
// Registers exactly the five WS7 variants through the frozen WS5 descriptor
// and registry APIs. Props reuse WS5 typed schema validation, WS3 safe-text
// limits and WS2 legacy defaults. Pure ESM: no Node built-ins, network or
// callbacks.

import {
  LEGACY_DEFAULTS,
  isValidScopeKey
} from '../../../../src/ws2-define/index.mjs';
import {
  defineModuleDescriptor,
  createModuleRegistry,
  textField,
  textArrayField,
  validateSiteSpec,
  makeError,
  safeLabel
} from '../ws5-implement/index.mjs';
import {
  WS7_VARIANT_IDS,
  WS7_VARIANT_SET,
  WS7_VARIANTS
} from './contract.mjs';

export const WS7_REGISTRY_ID = 'launch-and-own/ws7-variant-registry';

const PRESET_SUPPORT = Object.freeze(['fieldnote', 'signal']);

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

const SERVICES_FIELD = () => textArrayField({
  required: true,
  minItems: 1,
  maxItems: 6,
  itemMinChars: 1,
  itemMaxChars: 85,
  itemCodePrefix: 'service',
  source: 'spec.services',
  description: 'One to six public service names bound from spec.services.'
});

export const WS7_MODULES = Object.freeze([
  defineModuleDescriptor({
    id: 'navigation.classic',
    kind: 'shell',
    shellSlot: 'header',
    label: WS7_VARIANTS['navigation.classic'].label,
    description: WS7_VARIANTS['navigation.classic'].description,
    fields: { name: NAME_FIELD() },
    bindings: ['name'],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'all',
    order: 'first',
    requires: { contentFields: [], attachment: null, assets: 'none' }
  }),
  defineModuleDescriptor({
    id: 'footer.simple',
    kind: 'shell',
    shellSlot: 'footer',
    label: WS7_VARIANTS['footer.simple'].label,
    description: WS7_VARIANTS['footer.simple'].description,
    fields: { name: NAME_FIELD() },
    bindings: ['name'],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'all',
    order: 'last',
    requires: { contentFields: [], attachment: null, assets: 'none' }
  }),
  defineModuleDescriptor({
    id: 'hero.split',
    kind: 'content',
    label: WS7_VARIANTS['hero.split'].label,
    description: WS7_VARIANTS['hero.split'].description,
    fields: { name: NAME_FIELD(), tagline: TAGLINE_FIELD(), about: ABOUT_FIELD() },
    bindings: ['name', 'tagline', 'about'],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: 'first-content',
    requires: { contentFields: [], attachment: null, assets: 'none' }
  }),
  defineModuleDescriptor({
    id: 'about.split-story',
    kind: 'content',
    label: WS7_VARIANTS['about.split-story'].label,
    description: WS7_VARIANTS['about.split-story'].description,
    fields: { name: NAME_FIELD(), about: ABOUT_FIELD() },
    bindings: ['name', 'about'],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: null,
    requires: { contentFields: [], attachment: null, assets: 'none' }
  }),
  defineModuleDescriptor({
    id: 'services.icon-grid',
    kind: 'content',
    label: WS7_VARIANTS['services.icon-grid'].label,
    description: WS7_VARIANTS['services.icon-grid'].description,
    fields: { services: SERVICES_FIELD() },
    bindings: ['services'],
    presetSupport: [...PRESET_SUPPORT],
    defaultPage: 'index',
    order: null,
    requires: { contentFields: ['services'], attachment: null, assets: 'none' }
  })
]);

export const WS7_VARIANT_DESCRIPTOR_INDEX = Object.freeze(
  Object.fromEntries(WS7_MODULES.map(descriptor => [descriptor.id, descriptor]))
);

export const WS7_MODULE_REGISTRY = createModuleRegistry(WS7_MODULES, {
  id: WS7_REGISTRY_ID
});

function scopeError(code, path, message, moduleId = null, hint = null) {
  return makeError({
    code,
    message,
    path,
    field: path,
    page: null,
    moduleIndex: null,
    moduleId,
    hint
  });
}

// Validate a WS7 variant spec with WS5. Only WS7 variants are in scope even if
// a caller supplies an extended registry; legacy v1 stays on the legacy path.
export function validateVariantSite(input, options = {}) {
  const opts = options !== undefined && options !== null && typeof options === 'object' && !Array.isArray(options)
    ? options
    : {};
  const registry = opts.registry ?? WS7_MODULE_REGISTRY;
  const ws5Options = { registry };
  if (opts.scopeKey !== undefined) ws5Options.scopeKey = opts.scopeKey;
  if (opts.path !== undefined) ws5Options.path = opts.path;
  if (opts.contactForm !== undefined) ws5Options.contactForm = opts.contactForm;
  const result = validateSiteSpec(input, ws5Options);
  const errors = [...result.errors];
  if (result.mode === 'typed-validated' && Array.isArray(result.modules)) {
    for (const entry of result.modules) {
      if (!WS7_VARIANT_SET.has(entry.id)) {
        errors.push(scopeError(
          'module_outside_ws7_scope',
          'spec.modules[' + entry.index + '].id',
          'Module ' + safeLabel(entry.id) + ' is outside the WS7 variant scope (' + WS7_VARIANT_IDS.join(', ') + ')',
          entry.id,
          'Only the five WS7 variants may compose through the WS7 slice.'
        ));
      }
    }
  }
  if (errors.length === result.errors.length) return result;
  return Object.freeze({
    ...result,
    ok: false,
    errors: Object.freeze(errors)
  });
}

export function describeVariantRegistry() {
  return Object.freeze({
    id: WS7_MODULE_REGISTRY.id,
    variantIds: Object.freeze([...WS7_VARIANT_IDS]),
    moduleIds: Object.freeze([...WS7_MODULE_REGISTRY.moduleIds]),
    digest: WS7_MODULE_REGISTRY.digest
  });
}

export function isVariantScopeKey(scopeKey) {
  return isValidScopeKey(scopeKey);
}

export function variantScopeErrors(scopeKey, path = 'scopeKey') {
  if (isValidScopeKey(scopeKey)) return Object.freeze([]);
  return Object.freeze([scopeError(
    'invalid_scope_key',
    path,
    'scopeKey must be an opaque lowercase identifier (a-z, 0-9, :, _, -), 3-80 characters, with no @, whitespace, email or secret-like value'
  )]);
}
