// WS9 proof-site validation (M2 hub #313, work thread #335).
//
// Validates WS9 composition specs that extend the closed v2 spec with optional
// WS4 branding, optional unique module keys and closed WS8 module-level props.
// Reuses frozen WS2 constants, WS3 safe-text/email/secret checks, WS4 branding
// and contrast validation, WS5 typed schema/instance/link/asset helpers and
// WS6 route metadata. Unlike WS5's one-family-per-page rule, WS9 explicitly
// supports reordered, omitted and repeated content instances while keeping
// accessibility placement rules and deterministic unique instance ids.
// Pure ESM: no Node built-ins, DOM globals, network or callbacks.

import {
  COLOR_MODES,
  DENSITY_MODES,
  LEGACY_DEFAULTS,
  PAGE_IDS,
  PRESETS,
  ROUTE_RULES,
  isValidScopeKey
} from '../../../../src/ws2-define/index.mjs';
import {
  validateEmailAddress,
  validateNoSecrets,
  validateSafeText
} from '../../../../src/ws3-define/index.mjs';
import {
  resolveAppearance,
  validateBranding
} from '../../design-system/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  buildInstancePlan,
  classifyRequestedVersion,
  describeValue,
  makeError,
  safeLabel,
  validateInstancePlan,
  validateLinkSet,
  validateRoutes,
  validateSchemaValue,
  validateSpecAssets
} from '../ws5-implement/index.mjs';
import {
  WS9_LIMITS,
  WS9_SUPPORTED_MODULE_IDS,
  WS9_VALIDATION_SCHEMA,
  WS9_VALIDATION_VERSION
} from './contract.mjs';
import {
  WS9_MODULE_REGISTRY,
  isWs9SupportedModuleId
} from './descriptors.mjs';

export const WS9_EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/;
const MODULE_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ALLOWED_TOP_KEYS = Object.freeze([
  'version', 'name', 'tagline', 'about', 'services', 'contactEmail',
  'preset', 'colorMode', 'density', 'layout', 'branding', 'modules'
]);
const ALLOWED_MODULE_KEYS = Object.freeze(['id', 'page', 'key', 'props']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function errorKey(error) {
  return [
    error.code,
    error.path ?? '',
    error.field ?? '',
    error.page ?? '',
    error.moduleIndex ?? '',
    error.moduleId ?? ''
  ].join('|');
}

function dedupeErrors(errors) {
  const seen = new Set();
  const result = [];
  for (const entry of errors) {
    const key = errorKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entry);
  }
  return Object.freeze(result);
}

function normalizeSpecText(value) {
  return String(value).trim().replace(/\s+/g, ' ');
}

function validateOptions(options) {
  if (options === undefined) return {};
  if (!isPlainObject(options)) throw new TypeError('validateWs9Spec options must be an object');
  const allowed = ['scopeKey', 'path', 'links', 'requireScope'];
  for (const key of Object.keys(options)) {
    if (!allowed.includes(key)) {
      throw new TypeError('Unknown validateWs9Spec option: ' + safeLabel(key));
    }
  }
  return options;
}

function fieldOfPath(path) {
  if (typeof path !== 'string' || path.length === 0) return null;
  const clean = path.replace(/\[[0-9]+\]/g, '');
  const index = clean.lastIndexOf('.');
  return index >= 0 ? clean.slice(index + 1) : clean;
}

function mapDesignSystemErrors(errors, prefix, basePath, fallbackCode) {
  if (!Array.isArray(errors) || errors.length === 0) {
    return [makeError({
      code: fallbackCode,
      message: 'Appearance configuration is invalid',
      path: prefix,
      field: 'branding'
    })];
  }
  return errors.map(entry => {
    const relativePath = typeof entry?.path === 'string' && entry.path.length > 0
      ? entry.path
      : '';
    let fullPath = prefix;
    if (relativePath.startsWith(basePath + '.')) fullPath = relativePath;
    else if (relativePath.startsWith('branding')) fullPath = prefix + relativePath.slice('branding'.length);
    else if (relativePath) fullPath = prefix + '.' + relativePath;
    return makeError({
      code: typeof entry?.code === 'string' && entry.code.length > 0 ? entry.code : fallbackCode,
      message: typeof entry?.message === 'string' && entry.message.length > 0
        ? entry.message
        : 'Appearance configuration is invalid',
      path: fullPath,
      field: fieldOfPath(relativePath) ?? 'branding'
    });
  });
}

export function buildWs9CompositionSummary({
  resolved = [],
  normalized = null,
  pages = [],
  instancePlan = null,
  routePlan = null
} = {}) {
  const counts = {};
  for (const id of WS9_SUPPORTED_MODULE_IDS) counts[id] = 0;
  for (const entry of resolved) {
    if (typeof entry.id === 'string' && Object.hasOwn(counts, entry.id)) counts[entry.id] += 1;
  }
  const moduleOrder = resolved.map(entry => entry.id);
  const pageOrders = {};
  for (const page of Array.isArray(pages) ? pages : []) {
    pageOrders[page.page] = (Array.isArray(page.modules) ? page.modules : []).map(entry => entry.id);
  }
  const repeatedModuleIds = WS9_SUPPORTED_MODULE_IDS.filter(id => counts[id] > 1);
  const usedOriginalVariants = WS9_SUPPORTED_MODULE_IDS.filter(id => counts[id] > 0);
  const omittedOriginalVariants = WS9_SUPPORTED_MODULE_IDS.filter(id => counts[id] === 0);
  const repeatedInstances = [];
  const perPage = Array.isArray(pages) ? pages : (routePlan ? routePlan.pages.map(route => ({
    page: route.page,
    modules: resolved.filter(entry =>
      entry.descriptor.kind === 'content' && entry.page === route.page
    ).map(entry => ({ id: entry.id, key: entry.key, moduleIndex: entry.index }))
  })) : []);
  for (const page of perPage) {
    const byId = new Map();
    for (const moduleEntry of Array.isArray(page.modules) ? page.modules : []) {
      const list = byId.get(moduleEntry.id) ?? [];
      list.push(moduleEntry);
      byId.set(moduleEntry.id, list);
    }
    for (const [moduleId, list] of byId) {
      if (list.length > 1) {
        repeatedInstances.push(Object.freeze({
          moduleId,
          page: page.page,
          count: list.length,
          keys: Object.freeze(list.map(entry => entry.key ?? null)),
          moduleIndexes: Object.freeze(list.map(entry => entry.moduleIndex ?? entry.index ?? null))
        }));
      }
    }
  }
  const slotInstances = instancePlan && Array.isArray(instancePlan.pages)
    ? instancePlan.pages.map(page => Object.freeze({
      page: page.page,
      slots: Object.freeze(page.slots.map(slot => {
        const source = resolved.find(entry => entry.index === slot.moduleIndex);
        return Object.freeze({
          slot: slot.slot,
          moduleId: slot.moduleId,
          instanceId: slot.instanceId,
          key: source?.key ?? null
        });
      }))
    }))
    : [];
  return Object.freeze({
    supportedOriginalVariants: WS9_SUPPORTED_MODULE_IDS,
    usedOriginalVariants: Object.freeze(usedOriginalVariants),
    omittedOriginalVariants: Object.freeze(omittedOriginalVariants),
    moduleCounts: Object.freeze(counts),
    moduleOrder: Object.freeze(moduleOrder),
    pageOrders: Object.freeze(pageOrders),
    repeatedModuleIds: Object.freeze(repeatedModuleIds),
    repeatedInstances: Object.freeze(repeatedInstances),
    slotInstances: Object.freeze(slotInstances),
    reordered: Object.freeze(Object.values(pageOrders).map(order => [...order])),
    branding: Object.freeze(normalized?.branding ?? {}),
    preset: normalized?.preset ?? null,
    colorMode: normalized?.colorMode ?? null,
    density: normalized?.density ?? null,
    layout: normalized?.layout ?? null
  });
}

function deriveFieldProps(input, descriptor) {
  const propsRaw = {};
  for (const fieldName of descriptor.propSchema.fieldNames) {
    const fieldDefinition = descriptor.propSchema.fields[fieldName];
    let sourceName = fieldName;
    if (typeof fieldDefinition.source === 'string' && fieldDefinition.source.length > 0) {
      if (fieldDefinition.source === 'contactForm' || fieldDefinition.source.includes('contactForm')) {
        sourceName = 'contactForm';
      } else if (fieldDefinition.source.startsWith('spec.')) {
        sourceName = fieldDefinition.source.slice('spec.'.length);
      }
    }
    if (fieldName === 'contactForm' || sourceName === 'contactForm') continue;
    let value;
    if (Object.hasOwn(input, sourceName)) value = input[sourceName];
    else if (sourceName === 'services') value = [];
    else if (sourceName === 'contactEmail') value = '';
    else value = undefined;
    if (value !== undefined) propsRaw[fieldName] = value;
  }
  return propsRaw;
}

function legacyResult(classification) {
  return Object.freeze({
    schema: WS9_VALIDATION_SCHEMA,
    version: WS9_VALIDATION_VERSION,
    ok: true,
    specVersion: 1,
    mode: 'legacy-passthrough',
    legacy: true,
    registry: WS9_MODULE_REGISTRY.id,
    normalized: null,
    appearance: null,
    modules: Object.freeze([]),
    pages: Object.freeze([]),
    routePlan: null,
    instancePlan: null,
    linkResults: Object.freeze([]),
    composition: null,
    errors: Object.freeze([]),
    classification
  });
}

export function validateWs9Spec(input, options = {}) {
  const opts = validateOptions(options);
  const basePath = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : 'spec';
  const errors = [];
  const push = entry => errors.push(entry);
  const pushSpec = (code, field, message, hint = null) => {
    push(makeError({
      code,
      message,
      path: field ? basePath + '.' + field : basePath,
      field,
      page: null,
      moduleIndex: null,
      moduleId: null,
      hint
    }));
  };

  const classification = classifyRequestedVersion(input);
  if (!classification.ok) {
    for (const entry of classification.errors) {
      push(makeError({ ...entry, path: entry.path ? basePath + '.' + entry.path : basePath }));
    }
    return Object.freeze({
      schema: WS9_VALIDATION_SCHEMA,
      version: WS9_VALIDATION_VERSION,
      ok: false,
      specVersion: null,
      mode: 'unsupported',
      legacy: false,
      registry: WS9_MODULE_REGISTRY.id,
      normalized: null,
      appearance: null,
      modules: Object.freeze([]),
      pages: Object.freeze([]),
      routePlan: null,
      instancePlan: null,
      linkResults: Object.freeze([]),
      composition: null,
      errors: dedupeErrors(errors),
      classification
    });
  }
  if (classification.version === 1) {
    return legacyResult(classification);
  }

  if (!isPlainObject(input)) {
    pushSpec('invalid_site_spec', null, 'WS9 v2 proof spec must be an object');
    return Object.freeze({
      schema: WS9_VALIDATION_SCHEMA,
      version: WS9_VALIDATION_VERSION,
      ok: false,
      specVersion: 2,
      mode: 'typed-validated',
      legacy: false,
      registry: WS9_MODULE_REGISTRY.id,
      normalized: null,
      appearance: null,
      modules: Object.freeze([]),
      pages: Object.freeze([]),
      routePlan: null,
      instancePlan: null,
      linkResults: Object.freeze([]),
      composition: null,
      errors: dedupeErrors(errors),
      classification
    });
  }

  for (const key of Object.keys(input)) {
    if (!ALLOWED_TOP_KEYS.includes(key)) {
      pushSpec('unknown_field', key, 'Unknown WS9 proof spec field: ' + safeLabel(key));
    }
  }
  for (const finding of validateNoSecrets(input, { path: basePath }).errors) {
    const relative = finding.path === basePath
      ? null
      : finding.path.startsWith(basePath + '.') ? finding.path.slice(basePath.length + 1) : finding.path;
    push(makeError({
      code: finding.code,
      message: finding.message,
      path: finding.path,
      field: relative,
      page: null,
      moduleIndex: null,
      moduleId: null
    }));
  }

  let nameValue = null;
  let nameError = false;
  if (typeof input.name !== 'string') {
    pushSpec('name_required', 'name', 'Business name is required (must be plain text)');
    nameError = true;
  } else {
    const normalizedName = normalizeSpecText(input.name);
    if (!normalizedName) {
      pushSpec('name_required', 'name', 'Business name is required');
      nameError = true;
    }
    if (normalizedName.length > 80) {
      pushSpec('name_too_long', 'name', 'Business name must be 1-80 characters (found ' + normalizedName.length + ')');
    }
    const checked = validateSafeText(input.name, {
      path: 'name',
      allowEmpty: false,
      minChars: 1,
      maxChars: 80
    });
    for (const entry of checked.errors) {
      if (['text_required', 'text_too_long', 'text_too_short'].includes(entry.code)) continue;
      push(makeError({
        code: entry.code,
        message: 'name: ' + entry.message,
        path: basePath + '.name',
        field: 'name'
      }));
    }
    nameValue = normalizedName;
  }

  const optionalText = (field, maxChars) => {
    const raw = input[field];
    if (raw === undefined) return LEGACY_DEFAULTS[field];
    if (typeof raw !== 'string') {
      pushSpec(field + '_invalid_type', field, field + ' must be plain text');
      return undefined;
    }
    const normalized = normalizeSpecText(raw);
    if (normalized.length > maxChars) {
      pushSpec(field + '_too_long', field, field + ' must be at most ' + maxChars + ' characters (found ' + normalized.length + ')');
    }
    const checked = validateSafeText(raw, { path: field, allowEmpty: true, maxChars });
    for (const entry of checked.errors) {
      if (['text_required', 'text_too_long', 'text_too_short'].includes(entry.code)) continue;
      push(makeError({
        code: entry.code,
        message: field + ': ' + entry.message,
        path: basePath + '.' + field,
        field
      }));
    }
    return normalized;
  };
  const taglineValue = optionalText('tagline', 140);
  const aboutValue = optionalText('about', 650);

  let servicesValue = [];
  if (input.services !== undefined) {
    if (!Array.isArray(input.services)) {
      pushSpec('services_invalid_type', 'services', 'v2 services must be an array of plain-text strings');
    } else {
      if (input.services.length > 6) {
        pushSpec('services_too_many', 'services', 'Provide up to six services (found ' + input.services.length + ')');
      }
      input.services.forEach((service, index) => {
        const field = 'services[' + index + ']';
        if (typeof service !== 'string') {
          pushSpec('service_invalid_type', field, 'Service at ' + field + ' must be plain text');
          return;
        }
        const normalized = normalizeSpecText(service);
        if (!normalized) pushSpec('service_empty', field, 'Service at ' + field + ' must not be blank');
        if (normalized.length > 85) pushSpec('service_too_long', field, 'Service at ' + field + ' must be at most 85 characters');
        const checked = validateSafeText(service, { path: field, allowEmpty: false, minChars: 1, maxChars: 85 });
        for (const entry of checked.errors) {
          if (['text_required', 'text_too_long', 'text_too_short'].includes(entry.code)) continue;
          push(makeError({
            code: entry.code,
            message: field + ': ' + entry.message,
            path: basePath + '.' + field,
            field
          }));
        }
        servicesValue.push(normalized);
      });
    }
  }

  let contactEmailValue = '';
  if (input.contactEmail !== undefined) {
    if (typeof input.contactEmail !== 'string') {
      pushSpec('contact_email_invalid_type', 'contactEmail', 'Contact email must be plain text');
    } else {
      const normalizedEmail = normalizeSpecText(input.contactEmail);
      if (normalizedEmail.length > 254) {
        pushSpec('contact_email_too_long', 'contactEmail', 'Contact email must be at most 254 characters');
      }
      if (normalizedEmail && !WS9_EMAIL_PATTERN.test(normalizedEmail)) {
        pushSpec('contact_email_invalid', 'contactEmail', 'Contact email is not a valid email address');
      }
      const checked = validateEmailAddress(input.contactEmail, { path: 'contactEmail', maxChars: 254, allowEmpty: true });
      for (const entry of checked.errors) {
        if (['invalid_email', 'email_too_long', 'email_required'].includes(entry.code)) continue;
        push(makeError({
          code: entry.code,
          message: 'contactEmail: ' + entry.message,
          path: basePath + '.contactEmail',
          field: 'contactEmail'
        }));
      }
      contactEmailValue = normalizedEmail;
    }
  }

  let presetValue = null;
  let presetDef = null;
  if (typeof input.preset !== 'string' || !Object.hasOwn(PRESETS, input.preset)) {
    pushSpec(
      'unknown_preset',
      'preset',
      'Preset must be one of: ' + Object.keys(PRESETS).join(', ') + ' (received ' + describeValue(input.preset) + ')'
    );
  } else {
    presetValue = input.preset;
    presetDef = PRESETS[presetValue];
  }

  let colorModeValue = presetDef ? presetDef.defaultColorMode : null;
  if (input.colorMode !== undefined) {
    if (!COLOR_MODES.includes(input.colorMode)) {
      pushSpec('unsupported_color_mode', 'colorMode', 'Color mode must be one of: ' + COLOR_MODES.join(', ') + ' (received ' + describeValue(input.colorMode) + ')');
    } else {
      colorModeValue = input.colorMode;
    }
  }
  let densityValue = presetDef ? presetDef.defaultDensity : null;
  if (input.density !== undefined) {
    if (!DENSITY_MODES.includes(input.density)) {
      pushSpec('unsupported_density', 'density', 'Density must be one of: ' + DENSITY_MODES.join(', ') + ' (received ' + describeValue(input.density) + ')');
    } else {
      densityValue = input.density;
    }
  }

  let layoutValue = null;
  const rawLayout = input.layout ?? 'single-page';
  if (!ROUTE_RULES.allowedLayouts.includes(rawLayout)) {
    pushSpec('unsupported_layout', 'layout', 'Layout must be one of: ' + ROUTE_RULES.allowedLayouts.join(', ') + ' (received ' + describeValue(rawLayout) + ')');
  } else {
    layoutValue = rawLayout;
  }

  let brandingValue = Object.freeze({});
  let appearance = null;
  if (input.branding !== undefined) {
    const brandingCheck = validateBranding(input.branding, { path: basePath + '.branding' });
    if (!brandingCheck.ok) {
      for (const entry of brandingCheck.errors) {
        push(makeError({
          code: entry.code,
          message: entry.message,
          path: typeof entry.path === 'string' && entry.path.startsWith(basePath)
            ? entry.path
            : basePath + '.branding' + (entry.path ? '.' + entry.path : ''),
          field: fieldOfPath(entry.path) ?? 'branding'
        }));
      }
    } else {
      brandingValue = brandingCheck.value;
    }
  }
  if (presetValue && colorModeValue && densityValue) {
    try {
      const resolvedAppearance = resolveAppearance({
        preset: presetValue,
        colorMode: colorModeValue,
        density: densityValue,
        branding: brandingValue
      });
      appearance = Object.freeze({
        preset: resolvedAppearance.preset,
        presetName: resolvedAppearance.presetName,
        direction: resolvedAppearance.direction,
        colorMode: resolvedAppearance.colorMode,
        density: resolvedAppearance.density,
        brandName: resolvedAppearance.brandName,
        branding: resolvedAppearance.branding,
        contrastPasses: resolvedAppearance.contrast.passes
      });
    } catch (error) {
      const mapped = mapDesignSystemErrors(error?.errors, basePath + '.branding', basePath, error?.code ?? 'invalid_appearance');
      for (const entry of mapped) push(entry);
    }
  }

  const resolved = [];
  const resolvedByIndex = new Map();
  const seenKeys = new Map();
  if (!Array.isArray(input.modules) || input.modules.length === 0) {
    pushSpec('modules_required', 'modules', 'WS9 v2 proof spec requires a non-empty modules array');
  } else {
    if (input.modules.length > WS9_LIMITS.maxModulesPerSpec) {
      pushSpec('too_many_modules', 'modules', 'At most ' + WS9_LIMITS.maxModulesPerSpec + ' modules are allowed (found ' + input.modules.length + ')');
    }
    input.modules.forEach((entry, index) => {
      const local = 'modules[' + index + ']';
      const entryPath = basePath + '.' + local;
      if (!isPlainObject(entry)) {
        push(makeError({
          code: 'invalid_module_entry',
          message: 'Module entry at ' + local + ' must be an object { id, page?, key?, props? }',
          path: entryPath,
          field: local,
          moduleIndex: index
        }));
        return;
      }
      const rawId = entry.id;
      const rawIdLabel = typeof rawId === 'string' ? rawId : null;
      const descriptor = typeof rawId === 'string' && isWs9SupportedModuleId(rawId)
        ? WS9_MODULE_REGISTRY.get(rawId)
        : null;
      const defaultPageHint = descriptor ? descriptor.defaultPage : null;
      const rawPageValue = entry.page ?? defaultPageHint;
      const validPageHint = typeof rawPageValue === 'string' &&
        (rawPageValue === 'all' || PAGE_IDS.includes(rawPageValue))
        ? rawPageValue
        : null;

      for (const key of Object.keys(entry)) {
        if (!ALLOWED_MODULE_KEYS.includes(key)) {
          push(makeError({
            code: 'unknown_module_field',
            message: 'Unknown module field "' + safeLabel(key) + '" at ' + local,
            path: entryPath + '.' + key,
            field: key,
            page: validPageHint,
            moduleIndex: index,
            moduleId: rawIdLabel
          }));
        }
      }
      if (!descriptor) {
        const knownOutside = typeof rawId === 'string' && DEFAULT_MODULE_REGISTRY.has(rawId);
        if (knownOutside) {
          push(makeError({
            code: 'module_outside_ws9_scope',
            message: 'Module ' + safeLabel(rawId) + ' at ' + local + ' is a frozen base variant outside the WS9 composition scope',
            path: entryPath + '.id',
            field: 'id',
            page: validPageHint,
            moduleIndex: index,
            moduleId: rawIdLabel,
            hint: 'WS9 composes only the ten original WS7/WS8 variants.'
          }));
        } else {
          push(makeError({
            code: 'unknown_module_id',
            message: 'Module ' + (typeof rawId === 'string' ? safeLabel(rawId) : describeValue(rawId)) +
              ' at ' + local + ' is not a registered WS9 original variant',
            path: entryPath + '.id',
            field: 'id',
            page: validPageHint,
            moduleIndex: index,
            moduleId: rawIdLabel,
            hint: 'Supported WS9 variants: ' + WS9_SUPPORTED_MODULE_IDS.join(', ')
          }));
        }
        return;
      }

      if (entry.page !== undefined && typeof entry.page !== 'string') {
        push(makeError({
          code: 'invalid_module_page',
          message: 'Module page at ' + local + ' must be a string',
          path: entryPath + '.page',
          field: 'page',
          moduleIndex: index,
          moduleId: rawId
        }));
        return;
      }
      const page = entry.page ?? descriptor.defaultPage;
      const contextPage = descriptor.kind === 'shell' ? 'all' : (PAGE_IDS.includes(page) ? page : null);
      if (presetValue && !descriptor.presetSupport.includes(presetValue)) {
        push(makeError({
          code: 'module_not_supported_by_preset',
          message: 'Preset ' + presetValue + ' does not support registered module ' + rawId + ' at ' + local,
          path: entryPath + '.id',
          field: 'id',
          page: contextPage,
          moduleIndex: index,
          moduleId: rawId
        }));
      }
      if (descriptor.kind === 'shell') {
        if (page !== 'all') {
          push(makeError({
            code: 'shell_page_must_be_all',
            message: 'Shell module ' + rawId + ' at ' + local + ' must use page "all" (received ' + describeValue(page) + ')',
            path: entryPath + '.page',
            field: 'page',
            page: 'all',
            moduleIndex: index,
            moduleId: rawId
          }));
        }
      } else {
        if (typeof page !== 'string' || !PAGE_IDS.includes(page)) {
          push(makeError({
            code: 'unknown_module_page',
            message: 'Unknown page ' + describeValue(page) + ' for module ' + rawId + ' at ' + local,
            path: entryPath + '.page',
            field: 'page',
            moduleIndex: index,
            moduleId: rawId,
            hint: 'Pages must be one of: ' + PAGE_IDS.join(', ')
          }));
          return;
        }
        if (layoutValue === 'single-page' && page !== 'index') {
          push(makeError({
            code: 'page_not_available_in_single_page',
            message: 'Module ' + rawId + ' at ' + local + ' is assigned to page ' + page +
              ', but single-page layout emits only the index page',
            path: entryPath + '.page',
            field: 'page',
            page,
            moduleIndex: index,
            moduleId: rawId,
            hint: 'Use layout "multi-page" or assign this module to page "index".'
          }));
        }
      }

      let keyValue = null;
      if (entry.key !== undefined) {
        if (typeof entry.key !== 'string' || !MODULE_KEY_PATTERN.test(entry.key)) {
          push(makeError({
            code: 'invalid_module_key',
            message: 'Module key at ' + local + ' must be lowercase letters, digits and hyphens (up to 32 characters)',
            path: entryPath + '.key',
            field: 'key',
            page: contextPage,
            moduleIndex: index,
            moduleId: rawId
          }));
        } else if (seenKeys.has(entry.key)) {
          push(makeError({
            code: 'duplicate_module_key',
            message: 'Duplicate module key "' + entry.key + '" at ' + local + ' (already used at modules[' + seenKeys.get(entry.key) + '])',
            path: entryPath + '.key',
            field: 'key',
            page: contextPage,
            moduleIndex: index,
            moduleId: rawId
          }));
        } else {
          seenKeys.set(entry.key, index);
          keyValue = entry.key;
        }
      }

      let propsRaw;
      if (isWs9SupportedModuleId(rawId) && ['navigation.classic', 'footer.simple', 'hero.split', 'about.split-story', 'services.icon-grid'].includes(rawId)) {
        if (entry.props !== undefined) {
          push(makeError({
            code: 'props_not_allowed_for_builtin',
            message: 'Module-level props are not accepted for WS7 variant ' + safeLabel(rawId),
            path: entryPath + '.props',
            field: 'props',
            page: contextPage,
            moduleIndex: index,
            moduleId: rawId,
            hint: 'WS7 variants derive props from the closed v2 spec fields only.'
          }));
          propsRaw = deriveFieldProps(input, descriptor);
        } else {
          propsRaw = deriveFieldProps(input, descriptor);
        }
      } else if (entry.props !== undefined && !isPlainObject(entry.props)) {
        push(makeError({
          code: 'props_invalid_type',
          message: 'Module props for ' + safeLabel(rawId) + ' must be a closed object',
          path: entryPath + '.props',
          field: 'props',
          page: contextPage,
          moduleIndex: index,
          moduleId: rawId,
          hint: 'Provide props as an object matching the registered typed schema.'
        }));
        propsRaw = {};
      } else {
        propsRaw = entry.props === undefined ? {} : entry.props;
      }

      const validatedProps = validateSchemaValue(descriptor.propSchema, propsRaw, {
        path: entryPath + '.props',
        context: { page: contextPage, moduleIndex: index, moduleId: rawId }
      });
      for (const entryError of validatedProps.errors) push(entryError);
      for (const finding of validateNoSecrets(propsRaw, { path: entryPath + '.props' }).errors) {
        const relative = finding.path === entryPath + '.props'
          ? null
          : finding.path.startsWith(entryPath + '.props.') ? finding.path.slice((entryPath + '.props.').length) : finding.path;
        const field = relative ?? 'props';
        push(makeError({
          code: finding.code,
          message: finding.message,
          path: entryPath + '.props' + (relative ? '.' + relative : ''),
          field,
          page: contextPage,
          moduleIndex: index,
          moduleId: rawId
        }));
      }

      const item = {
        index,
        id: rawId,
        descriptor,
        page,
        key: keyValue,
        props: validatedProps.values
      };
      resolved.push(item);
      resolvedByIndex.set(index, item);
    });
  }

  const headerShells = resolved.filter(item =>
    item.descriptor.kind === 'shell' && item.descriptor.shellSlot === 'header'
  );
  const footerShells = resolved.filter(item =>
    item.descriptor.kind === 'shell' && item.descriptor.shellSlot === 'footer'
  );
  if (headerShells.length !== 1) {
    push(makeError({
      code: 'required_shell_count',
      message: 'Exactly one header slot shell module is required (found ' + headerShells.length + ')',
      path: basePath + '.modules',
      field: 'modules',
      page: 'all'
    }));
  }
  if (footerShells.length !== 1) {
    push(makeError({
      code: 'required_shell_count',
      message: 'Exactly one footer slot shell module is required (found ' + footerShells.length + ')',
      path: basePath + '.modules',
      field: 'modules',
      page: 'all'
    }));
  }
  if (resolved.length > 0) {
    const first = resolved[0];
    if (!(first.descriptor.kind === 'shell' && first.descriptor.shellSlot === 'header')) {
      push(makeError({
        code: 'header_must_be_first',
        message: 'Header module must be the first module in the spec; found ' + first.id + ' at modules[' + first.index + ']',
        path: basePath + '.modules[' + first.index + ']',
        field: 'module',
        page: 'all',
        moduleIndex: first.index,
        moduleId: first.id
      }));
    }
    const last = resolved[resolved.length - 1];
    if (!(last.descriptor.kind === 'shell' && last.descriptor.shellSlot === 'footer')) {
      push(makeError({
        code: 'footer_must_be_last',
        message: 'Footer module must be the last module in the spec; found ' + last.id + ' at modules[' + last.index + ']',
        path: basePath + '.modules[' + last.index + ']',
        field: 'module',
        page: 'all',
        moduleIndex: last.index,
        moduleId: last.id
      }));
    }
  }

  const contentValues = {
    name: nameValue,
    tagline: taglineValue,
    about: aboutValue,
    services: servicesValue,
    contactEmail: contactEmailValue
  };
  for (const item of resolved) {
    for (const requiredField of item.descriptor.requires.contentFields) {
      const value = contentValues[requiredField];
      const satisfied = Array.isArray(value)
        ? value.length > 0
        : typeof value === 'string' ? value.length > 0 : false;
      if (satisfied) continue;
      if (requiredField === 'services') {
        push(makeError({
          code: 'services_required_for_module',
          message: 'Module ' + item.id + ' at modules[' + item.index + '] requires at least one service in spec.services',
          path: basePath + '.services',
          field: 'services',
          page: item.descriptor.kind === 'shell' ? 'all' : item.page,
          moduleIndex: item.index,
          moduleId: item.id
        }));
      } else {
        push(makeError({
          code: 'missing_content_dependency',
          message: 'Module ' + item.id + ' at modules[' + item.index + '] requires non-empty spec.' + requiredField,
          path: basePath + '.' + requiredField,
          field: requiredField,
          page: item.descriptor.kind === 'shell' ? 'all' : item.page,
          moduleIndex: item.index,
          moduleId: item.id
        }));
      }
    }
  }

  for (const page of PAGE_IDS) {
    const pageEntries = resolved.filter(item =>
      item.descriptor.kind === 'content' && item.page === page
    );
    if (layoutValue === 'multi-page' && pageEntries.length === 0) {
      push(makeError({
        code: 'missing_page_content',
        message: 'Multi-page layout requires at least one content module on page "' + page + '"',
        path: basePath + '.modules',
        field: 'modules',
        page
      }));
    }
    if (layoutValue === 'single-page' && page === 'index' && pageEntries.length === 0) {
      push(makeError({
        code: 'missing_page_content',
        message: 'Single-page layout requires at least one content module on page "index"',
        path: basePath + '.modules',
        field: 'modules',
        page: 'index'
      }));
    }
    if (pageEntries.length > WS9_LIMITS.maxContentModulesPerPage) {
      push(makeError({
        code: 'too_many_page_modules',
        message: 'Page "' + page + '" has ' + pageEntries.length + ' content modules; at most ' +
          WS9_LIMITS.maxContentModulesPerPage + ' are allowed',
        path: basePath + '.modules',
        field: 'modules',
        page
      }));
    }
    const heroes = pageEntries.filter(item => item.descriptor.family === 'hero' || item.descriptor.order === 'first-content');
    if (heroes.length > WS9_LIMITS.maxHeroPerPage) {
      push(makeError({
        code: 'multiple_hero_modules',
        message: 'Only one hero module is allowed on page "' + page + '"; found ' + heroes.length,
        path: basePath + '.modules[' + heroes[1].index + ']',
        field: 'module',
        page,
        moduleIndex: heroes[1].index,
        moduleId: heroes[1].id,
        hint: 'A page keeps exactly one h1; repeat non-hero content modules instead.'
      }));
    } else if (heroes.length === 1) {
      const heroPosition = pageEntries.indexOf(heroes[0]);
      if (heroPosition > 0) {
        push(makeError({
          code: 'hero_must_be_first_content',
          message: 'Hero module ' + heroes[0].id + ' must be the first content module on page "' + page + '" (found at position ' + (heroPosition + 1) + ')',
          path: basePath + '.modules[' + heroes[0].index + ']',
          field: 'module',
          page,
          moduleIndex: heroes[0].index,
          moduleId: heroes[0].id
        }));
      }
    }
    const contactEntries = pageEntries.filter(item => item.descriptor.family === 'contact' || item.descriptor.order === 'last-content');
    if (contactEntries.length > WS9_LIMITS.maxContactPerPage) {
      push(makeError({
        code: 'multiple_contact_modules',
        message: 'Only one contact module is allowed on page "' + page + '"; found ' + contactEntries.length,
        path: basePath + '.modules[' + contactEntries[1].index + ']',
        field: 'module',
        page,
        moduleIndex: contactEntries[1].index,
        moduleId: contactEntries[1].id
      }));
    } else if (contactEntries.length === 1) {
      if (pageEntries.indexOf(contactEntries[0]) !== pageEntries.length - 1) {
        push(makeError({
          code: 'contact_must_be_last_content',
          message: 'Contact module ' + contactEntries[0].id + ' must be the last content module on page "' + page + '"',
          path: basePath + '.modules[' + contactEntries[0].index + ']',
          field: 'module',
          page,
          moduleIndex: contactEntries[0].index,
          moduleId: contactEntries[0].id
        }));
      }
    }
    const heroPosition = heroes.length > 0 ? pageEntries.indexOf(heroes[0]) : -1;
    const contactEntry = contactEntries.length === 1 ? contactEntries[0] : null;
    const contactPosition = contactEntry ? pageEntries.indexOf(contactEntry) : -1;
    for (const cta of pageEntries.filter(item => item.descriptor.family === 'cta' || item.descriptor.order === 'after-hero-before-contact')) {
      const ctaPosition = pageEntries.indexOf(cta);
      if (heroPosition >= 0 && ctaPosition < heroPosition) {
        push(makeError({
          code: 'cta_order_invalid',
          message: 'CTA module ' + cta.id + ' must follow the hero on page "' + page + '"',
          path: basePath + '.modules[' + cta.index + ']',
          field: 'module',
          page,
          moduleIndex: cta.index,
          moduleId: cta.id
        }));
      }
      if (contactPosition >= 0 && ctaPosition > contactPosition) {
        push(makeError({
          code: 'cta_order_invalid',
          message: 'CTA module ' + cta.id + ' must precede contact on page "' + page + '"',
          path: basePath + '.modules[' + cta.index + ']',
          field: 'module',
          page,
          moduleIndex: cta.index,
          moduleId: cta.id
        }));
      }
    }
  }

  const specAssets = validateSpecAssets(input, { path: basePath });
  for (const entry of specAssets.errors) push(entry);

  let routePlan = null;
  if (layoutValue) {
    const routeValidation = validateRoutes(layoutValue);
    routePlan = routeValidation.plan;
    for (const entry of routeValidation.errors) {
      push(makeError({ ...entry, path: basePath + '.' + (entry.path || 'routePlan') }));
    }
  }
  const pages = routePlan
    ? routePlan.pages.map(route => Object.freeze({
      page: route.page,
      routeId: route.routeId,
      path: route.filePath,
      urlPath: route.urlPath,
      urlAliases: route.urlAliases,
      modules: Object.freeze(
        resolved
          .filter(item => item.descriptor.kind === 'content' && item.page === route.page)
          .map(item => Object.freeze({
            index: item.index,
            id: item.id,
            page: item.page,
            family: item.descriptor.family,
            key: item.key,
            props: item.props
          }))
      )
    }))
    : [];

  let instancePlan = null;
  if (Object.hasOwn(opts, 'scopeKey') && opts.scopeKey !== undefined) {
    if (!isValidScopeKey(opts.scopeKey)) {
      push(makeError({
        code: 'invalid_scope_key',
        message: 'scopeKey must be an opaque lowercase identifier (a-z, 0-9, :, _, -), 3-80 characters, with no @, whitespace, email or secret-like value',
        path: 'scopeKey',
        field: 'scopeKey',
        page: null,
        moduleIndex: null,
        moduleId: null,
        hint: 'Use an opaque runtime id such as site:<slug>; never a customer name, email or token.'
      }));
    } else if (layoutValue && headerShells.length === 1 && footerShells.length === 1 &&
      resolved.every(item => item.descriptor.kind === 'content'
        ? PAGE_IDS.includes(item.page)
        : item.page === 'all') &&
      !errors.some(entry => [
        'unknown_module_id',
        'module_outside_ws9_scope',
        'invalid_module_entry',
        'invalid_module_page',
        'unknown_module_page',
        'shell_page_must_be_all'
      ].includes(entry.code))) {
      try {
        const plan = buildInstancePlan(input, { scopeKey: opts.scopeKey, registry: WS9_MODULE_REGISTRY });
        const planValidation = validateInstancePlan(plan, {
          spec: input,
          scopeKey: opts.scopeKey,
          registry: WS9_MODULE_REGISTRY
        });
        for (const entry of planValidation.errors) push(entry);
        instancePlan = plan;
      } catch (error) {
        push(makeError({
          code: typeof error?.code === 'string' ? error.code : 'instance_plan_failed',
          message: error instanceof Error ? error.message : 'Instance plan could not be built',
          path: basePath + '.modules',
          field: 'modules',
          page: null,
          moduleIndex: null,
          moduleId: null
        }));
      }
    }
  }

  let linkResults = [];
  if (Object.hasOwn(opts, 'links') && opts.links !== undefined) {
    const linkValidation = validateLinkSet(opts.links, {
      spec: input,
      plan: instancePlan,
      layout: layoutValue,
      basePath: basePath + '.links'
    });
    for (const entry of linkValidation.errors) push(entry);
    linkResults = [...linkValidation.results];
  }

  const normalized = Object.freeze({
    version: 2,
    name: nameError ? null : nameValue,
    tagline: taglineValue ?? LEGACY_DEFAULTS.tagline,
    about: aboutValue ?? LEGACY_DEFAULTS.about,
    services: Object.freeze([...servicesValue]),
    contactEmail: contactEmailValue,
    preset: presetValue,
    colorMode: colorModeValue,
    density: densityValue,
    layout: layoutValue,
    branding: brandingValue,
    modules: Object.freeze(resolved.map(item => Object.freeze({
      id: item.id,
      page: item.page,
      key: item.key,
      props: item.props
    })))
  });

  const moduleList = Object.freeze(resolved.map(item => Object.freeze({
    index: item.index,
    id: item.id,
    page: item.page,
    key: item.key,
    family: item.descriptor.family,
    kind: item.descriptor.kind,
    schemaVersion: item.descriptor.propSchema.version,
    registered: true,
    props: item.props
  })));

  const composition = buildWs9CompositionSummary({
    resolved,
    normalized,
    pages,
    instancePlan,
    routePlan
  });

  const finalErrors = dedupeErrors(errors);
  return Object.freeze({
    schema: WS9_VALIDATION_SCHEMA,
    version: WS9_VALIDATION_VERSION,
    ok: finalErrors.length === 0,
    specVersion: 2,
    mode: 'typed-validated',
    legacy: false,
    registry: WS9_MODULE_REGISTRY.id,
    normalized,
    appearance,
    modules: moduleList,
    pages: Object.freeze(pages),
    routePlan,
    instancePlan,
    linkResults: Object.freeze(linkResults),
    composition,
    errors: finalErrors,
    classification
  });
}

export const validateDesignSpec = validateWs9Spec;
export const validateSpec = validateWs9Spec;
