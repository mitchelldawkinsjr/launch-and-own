// WS2 site-spec versioning, v2 shape, deterministic digest and provenance
// descriptor (hub #313, work thread #317).
//
// Version dispatch is explicit: legacy unversioned specs keep the existing
// site/render-site.mjs path byte-for-byte; version 2 selects the proposed
// design contract. WS3 owns the full typed-props/validation/render/export
// contract; this module freezes the version boundary and the WS2 authoring
// shape used by the fixtures.

import { PRESETS, PRESET_IDS, COLOR_MODES, DENSITY_MODES } from './presets.mjs';
import {
  MODULE_VARIANT_INDEX,
  MODULE_ID_PATTERN,
  MODULE_RULES,
  MODULE_FAMILY_IDS
} from './modules.mjs';
import { ROUTE_RULES, PAGE_IDS } from './routes-assets.mjs';
import { sha256Hex } from './sha256.mjs';

export const SITE_SPEC_SCHEMA = 'launch-and-own/site-spec';
export const LEGACY_SITE_SPEC_VERSION = 1;
export const CURRENT_SITE_SPEC_VERSION = 2;

export const LEGACY_DEFAULTS = Object.freeze({
  tagline: 'A welcoming place to discover what we do',
  about: "We're glad you're here. Explore our services and get in touch to learn more.",
  contactEmail: ''
});

export const SITE_SPEC_V2_FIELDS = Object.freeze([
  Object.freeze({ name: 'version', required: true, type: 'number', const: 2 }),
  Object.freeze({ name: 'name', required: true, type: 'string', minChars: 1, maxChars: 80 }),
  Object.freeze({ name: 'tagline', required: false, type: 'string', maxChars: 140, defaultValue: LEGACY_DEFAULTS.tagline }),
  Object.freeze({ name: 'about', required: false, type: 'string', maxChars: 650, defaultValue: LEGACY_DEFAULTS.about }),
  Object.freeze({
    name: 'services', required: false, type: 'array<string>', maxItems: 6, itemMaxChars: 85,
    note: 'v2 authoring uses an array; legacy newline strings belong to v1 only.'
  }),
  Object.freeze({
    name: 'contactEmail', required: false, type: 'string', maxChars: 254,
    defaultValue: '', pattern: '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,63}$'
  }),
  Object.freeze({ name: 'preset', required: true, type: 'enum', values: PRESET_IDS }),
  Object.freeze({ name: 'colorMode', required: false, type: 'enum', values: COLOR_MODES, defaultValue: 'preset.defaultColorMode' }),
  Object.freeze({ name: 'density', required: false, type: 'enum', values: DENSITY_MODES, defaultValue: 'preset.defaultDensity' }),
  Object.freeze({ name: 'layout', required: false, type: 'enum', values: ROUTE_RULES.allowedLayouts, defaultValue: 'single-page' }),
  Object.freeze({
    name: 'modules', required: true, type: 'array<{id,page?}>', maxItems: MODULE_RULES.maxModulesPerSpec,
    item: Object.freeze({
      allowedKeys: Object.freeze(['id', 'page']),
      idPattern: MODULE_ID_PATTERN.source,
      pageDefaultByKind: MODULE_RULES.defaultPageByKind
    })
  })
]);

export const SITE_SPEC_V2_ALLOWED_KEYS = Object.freeze(SITE_SPEC_V2_FIELDS.map(field => field.name));
export const SITE_SPEC_V2_DEFAULTS = Object.freeze({
  tagline: LEGACY_DEFAULTS.tagline,
  about: LEGACY_DEFAULTS.about,
  services: Object.freeze([]),
  contactEmail: LEGACY_DEFAULTS.contactEmail,
  layout: 'single-page'
});

export const SITE_SPEC_VERSIONS = Object.freeze({
  1: Object.freeze({
    id: 1,
    schema: SITE_SPEC_SCHEMA,
    status: 'legacy-frozen',
    versionField: 'absent-or-explicit-1',
    renderer: 'site/render-site.mjs',
    bundleRenderer: 'site/render-site-bundle.mjs',
    fields: Object.freeze(['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']),
    unknownKeys: 'dropped by legacy normalizeSite',
    themeVocabulary: Object.freeze(['ocean', 'forest', 'sunset', 'graphite']),
    note:
      'Stored legacy specs without a version field and explicit version:1 specs dispatch to the ' +
      'unchanged legacy renderer. Never auto-upgrade a legacy spec to v2.'
  }),
  2: Object.freeze({
    id: 2,
    schema: SITE_SPEC_SCHEMA,
    status: 'proposed-awaiting-owner-approval',
    versionField: 'required',
    renderer: 'src/ws2-define contract (future pure design renderer; not wired)',
    fields: SITE_SPEC_V2_FIELDS,
    unknownKeys: 'rejected',
    note:
      'v2 is an explicit opt-in design spec. Legacy stored plan_json.site stays on v1 until an ' +
      'owner-approved structured migration writes version:2.'
  })
});

export const VERSION_DISPATCH_RULES = Object.freeze([
  'Missing version field -> legacy v1 renderer, byte-for-byte unchanged.',
  'version === 1 -> legacy v1 renderer, byte-for-byte unchanged.',
  'version === 2 -> proposed v2 design contract (validated by WS3 contract, rendered by design package).',
  'Any other value (including strings, 0, 3, null) throws unsupported_site_spec_version.',
  'Legacy stored specs are never silently upgraded; v2 requires explicit version:2 and rejects unknown keys.',
  'The existing managed-site-config sidecar schema/version is separate and unchanged.'
]);

export class SiteSpecVersionError extends Error {
  constructor(code, message, version) {
    super(message);
    this.name = 'SiteSpecVersionError';
    this.code = code;
    if (version !== undefined) this.version = version;
  }
}

export function classifySiteSpecVersion(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new SiteSpecVersionError('invalid_site_spec', 'Site spec must be an object');
  }
  if (!Object.hasOwn(input, 'version') || input.version === undefined) {
    return Object.freeze({
      version: 1,
      family: 'legacy',
      explicit: false,
      renderer: 'site/render-site.mjs',
      bundleRenderer: 'site/render-site-bundle.mjs'
    });
  }
  if (input.version === 1) {
    return Object.freeze({
      version: 1,
      family: 'legacy',
      explicit: true,
      renderer: 'site/render-site.mjs',
      bundleRenderer: 'site/render-site-bundle.mjs'
    });
  }
  if (input.version === 2) {
    return Object.freeze({
      version: 2,
      family: 'design',
      explicit: true,
      renderer: 'src/ws2-define (future pure design renderer; not wired)',
      bundleRenderer: null
    });
  }
  throw new SiteSpecVersionError(
    'unsupported_site_spec_version',
    'Unsupported site spec version: ' + JSON.stringify(input.version),
    input.version
  );
}

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/;

const normalizeText = value => value.trim().replace(/\s+/g, ' ');

export function validateSiteSpecV2(input) {
  const errors = [];
  const push = (code, path, message) => errors.push(Object.freeze({ code, path, message }));

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    push('invalid_spec', '', 'Site spec must be an object');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }

  for (const key of Object.keys(input)) {
    if (!SITE_SPEC_V2_ALLOWED_KEYS.includes(key)) {
      push('unknown_field', key, 'Unknown v2 site spec field: ' + key);
    }
  }

  if (input.version !== 2) {
    push('unsupported_site_spec_version', 'version', 'v2 spec requires version: 2');
  }

  if (typeof input.name !== 'string') {
    push('name_required', 'name', 'Business name is required');
  } else {
    const name = normalizeText(input.name);
    if (!name) push('name_required', 'name', 'Business name is required');
    if (name.length > 80) push('name_too_long', 'name', 'Business name must be 1-80 characters');
  }

  for (const field of ['tagline', 'about']) {
    if (input[field] === undefined) continue;
    if (typeof input[field] !== 'string') {
      push(field + '_invalid_type', field, field + ' must be text');
      continue;
    }
    const max = field === 'tagline' ? 140 : 650;
    if (normalizeText(input[field]).length > max) {
      push(field + '_too_long', field, field + ' must be at most ' + max + ' characters');
    }
  }

  let services = [];
  if (input.services !== undefined) {
    if (!Array.isArray(input.services)) {
      push('services_invalid_type', 'services', 'v2 services must be an array of strings');
    } else {
      if (input.services.length > 6) push('services_too_many', 'services', 'Provide up to six services');
      input.services.forEach((service, index) => {
        if (typeof service !== 'string') {
          push('service_invalid_type', 'services[' + index + ']', 'Service must be text');
          return;
        }
        const text = normalizeText(service);
        if (!text) push('service_empty', 'services[' + index + ']', 'Service must not be blank');
        if (text.length > 85) push('service_too_long', 'services[' + index + ']', 'Service must be at most 85 characters');
      });
      services = input.services;
    }
  }

  if (input.contactEmail !== undefined) {
    if (typeof input.contactEmail !== 'string') {
      push('contact_email_invalid_type', 'contactEmail', 'Contact email must be text');
    } else {
      const email = normalizeText(input.contactEmail);
      if (email.length > 254) push('contact_email_too_long', 'contactEmail', 'Contact email must be at most 254 characters');
      if (email && !EMAIL_PATTERN.test(email)) {
        push('contact_email_invalid', 'contactEmail', 'Contact email is not a valid email address');
      }
    }
  }

  const presetValid = typeof input.preset === 'string' && Object.hasOwn(PRESETS, input.preset);
  if (!presetValid) {
    push('unknown_preset', 'preset', 'Preset must be one of: ' + PRESET_IDS.join(', '));
  }
  const preset = presetValid ? PRESETS[input.preset] : null;

  if (input.colorMode !== undefined && !COLOR_MODES.includes(input.colorMode)) {
    push('unsupported_color_mode', 'colorMode', 'Color mode must be one of: ' + COLOR_MODES.join(', '));
  }
  if (input.density !== undefined && !DENSITY_MODES.includes(input.density)) {
    push('unsupported_density', 'density', 'Density must be one of: ' + DENSITY_MODES.join(', '));
  }
  const layout = input.layout ?? 'single-page';
  if (!ROUTE_RULES.allowedLayouts.includes(layout)) {
    push('unsupported_layout', 'layout', 'Layout must be one of: ' + ROUTE_RULES.allowedLayouts.join(', '));
  }

  const modules = input.modules;
  if (!Array.isArray(modules) || modules.length === 0) {
    push('modules_required', 'modules', 'v2 spec requires a non-empty modules array');
  } else if (modules.length > MODULE_RULES.maxModulesPerSpec) {
    push('too_many_modules', 'modules', 'At most ' + MODULE_RULES.maxModulesPerSpec + ' modules are allowed');
  }

  if (Array.isArray(modules)) {
    const entries = [];
    modules.forEach((entry, index) => {
      const path = 'modules[' + index + ']';
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        push('invalid_module_entry', path, 'Module entry must be an object');
        return;
      }
      for (const key of Object.keys(entry)) {
        if (!['id', 'page'].includes(key)) push('unknown_module_field', path + '.' + key, 'Unknown module field: ' + key);
      }
      const variant = typeof entry.id === 'string' ? MODULE_VARIANT_INDEX[entry.id] : null;
      if (typeof entry.id !== 'string' || !MODULE_ID_PATTERN.test(entry.id) || !variant) {
        push('unknown_module_id', path + '.id', 'Unknown module family/variant ID: ' + String(entry.id));
        return;
      }
      if (preset && !preset.supportedModuleIds.includes(entry.id)) {
        push('module_not_supported_by_preset', path + '.id', 'Preset ' + preset.id + ' does not support ' + entry.id);
      }
      const page = entry.page ?? variant.defaultPage;
      if (typeof page !== 'string') {
        push('invalid_module_page', path + '.page', 'Module page must be a string');
        return;
      }
      if (variant.kind === 'shell') {
        if (page !== 'all') push('shell_page_must_be_all', path + '.page', 'Shell modules must use page "all"');
      } else {
        if (!PAGE_IDS.includes(page)) {
          push('unknown_module_page', path + '.page', 'Unknown page: ' + page);
          return;
        }
        if (layout === 'single-page' && page !== 'index') {
          push('page_not_available_in_single_page', path + '.page', 'Single-page layout only allows the index page');
        }
      }
      entries.push({ index, path, variant, page, family: variant.family });
    });

    const familyCounts = Object.fromEntries(MODULE_FAMILY_IDS.map(id => [id, 0]));
    for (const item of entries) familyCounts[item.family] += 1;
    for (const requiredFamily of MODULE_RULES.requiredFamilies) {
      if (familyCounts[requiredFamily] !== 1) {
        push('required_shell_count', 'modules', 'Exactly one ' + requiredFamily + ' module is required');
      }
    }
    if (entries.length > 0) {
      if (entries[0].family !== 'header') push('header_must_be_first', 'modules[0]', 'Header must be the first module');
      if (entries[entries.length - 1].family !== 'footer') {
        push('footer_must_be_last', 'modules[' + (modules.length - 1) + ']', 'Footer must be the last module');
      }
    }

    const seen = new Set();
    const perPage = Object.fromEntries(PAGE_IDS.map(page => [page, []]));
    for (const item of entries) {
      const key = item.variant.id + '@' + item.page;
      if (seen.has(key)) push('duplicate_module', item.path, 'Duplicate module entry: ' + key);
      seen.add(key);
      if (item.variant.kind === 'content' && perPage[item.page]) perPage[item.page].push(item);
    }

    for (const page of PAGE_IDS) {
      const pageEntries = perPage[page];
      if (layout === 'multi-page' && pageEntries.length === 0) {
        push('missing_page_content', 'modules', 'Multi-page layout requires content for page: ' + page);
      }
      if (layout === 'single-page' && page === 'index' && pageEntries.length === 0) {
        push('missing_page_content', 'modules', 'Index page requires at least one content module');
      }
      if (pageEntries.length > MODULE_RULES.maxContentModulesPerPage) {
        push('too_many_page_modules', 'modules', 'Page ' + page + ' has too many content modules');
      }
      const families = new Map();
      for (const item of pageEntries) {
        families.set(item.family, (families.get(item.family) ?? 0) + 1);
        if (families.get(item.family) > MODULE_RULES.maxFamilyPerPage) {
          push('duplicate_module_family_on_page', item.path, 'Only one ' + item.family + ' module is allowed on page ' + page);
        }
      }
      const heroIndex = pageEntries.findIndex(item => item.family === 'hero');
      if (heroIndex > 0) push('hero_must_be_first_content', pageEntries[heroIndex].path, 'Hero must be the first content module on ' + page);
      const contactIndex = pageEntries.findIndex(item => item.family === 'contact');
      if (contactIndex >= 0 && contactIndex !== pageEntries.length - 1) {
        push('contact_must_be_last_content', pageEntries[contactIndex].path, 'Contact must be the last content module on ' + page);
      }
      const ctaIndex = pageEntries.findIndex(item => item.family === 'cta');
      if (ctaIndex >= 0) {
        if (heroIndex >= 0 && ctaIndex < heroIndex) {
          push('cta_order_invalid', pageEntries[ctaIndex].path, 'CTA must follow the hero');
        }
        if (contactIndex >= 0 && ctaIndex > contactIndex) {
          push('cta_order_invalid', pageEntries[ctaIndex].path, 'CTA must precede contact');
        }
      }
    }

    const usesServices = entries.some(item => item.family === 'services');
    if (usesServices && Array.isArray(services) && services.length === 0) {
      push('services_required_for_module', 'services', 'A services module requires at least one service');
    }
  }

  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

export function canonicalSpecJson(spec) {
  return canonicalJson(spec);
}

export function specDigest(spec) {
  return sha256Hex(canonicalSpecJson(spec));
}

export const PROVENANCE_SCHEMA = 'launch-and-own/design-provenance';
export const PROVENANCE_VERSION = 1;
export const RENDERER_VERSION = 1;

export const PROVENANCE_CONTRACT = Object.freeze({
  schema: PROVENANCE_SCHEMA,
  version: PROVENANCE_VERSION,
  renderer: 'launch-and-own/design-renderer',
  rendererVersion: RENDERER_VERSION,
  fields: Object.freeze([
    'schema', 'version', 'specVersion', 'preset', 'colorMode', 'density', 'layout',
    'modules', 'renderer', 'rendererVersion', 'assetStatus', 'source', 'specDigest'
  ]),
  digestRule: 'SHA-256 over canonical JSON (sorted object keys, preserved array order) of the exact v2 spec.',
  exclusions: Object.freeze([
    'name', 'tagline', 'about', 'services', 'contactEmail values',
    'scopeKey', 'owner/account ids', 'provider tokens', 'form submissions'
  ]),
  note:
    'Provenance identifies the design contract, selected preset/mode/density/modules and exact ' +
    'spec digest without repeating customer copy, email or runtime scope keys.'
});

export function buildProvenance(spec) {
  const validation = validateSiteSpecV2(spec);
  if (!validation.ok) {
    const codes = validation.errors.map(error => error.code).join(', ');
    throw new Error('Cannot build provenance for invalid v2 site spec: ' + codes);
  }
  const preset = PRESETS[spec.preset];
  const modules = spec.modules.map(entry => {
    const variant = MODULE_VARIANT_INDEX[entry.id];
    return Object.freeze({
      id: entry.id,
      page: entry.page ?? variant.defaultPage
    });
  });
  return Object.freeze({
    schema: PROVENANCE_SCHEMA,
    version: PROVENANCE_VERSION,
    specVersion: 2,
    preset: spec.preset,
    colorMode: spec.colorMode ?? preset.defaultColorMode,
    density: spec.density ?? preset.defaultDensity,
    layout: spec.layout ?? 'single-page',
    modules: Object.freeze(modules),
    renderer: 'launch-and-own/design-renderer',
    rendererVersion: RENDERER_VERSION,
    assetStatus: 'none',
    source: 'generated',
    specDigest: specDigest(spec)
  });
}
