// WS5 site-spec validator (M2 hub #313, work thread #331).
//
// Validates v2 design specs against a registered module registry with typed
// props, descriptive page/module/field errors, version dispatch, unique
// instance IDs, static route/internal-link checks and disabled-asset refusal.
// v1 legacy specs dispatch unchanged; unsupported versions are refused. Pure
// ESM: no Node built-ins, DOM globals, network, writes or callbacks.

import {
  PRESETS,
  PRESET_IDS,
  COLOR_MODES,
  DENSITY_MODES,
  PAGE_IDS,
  ROUTE_RULES,
  LEGACY_DEFAULTS,
  MODULE_ID_PATTERN,
  MODULE_RULES,
  SITE_SPEC_V2_ALLOWED_KEYS,
  isValidScopeKey
} from '../../../../src/ws2-define/index.mjs';
import {
  validateSafeText,
  validateEmailAddress,
  validateContactFormAttachment,
  validateNoSecrets
} from '../../../../src/ws3-define/index.mjs';
import { makeError, describeValue, redactSecrets, safeLabel } from './errors.mjs';
import { validateSchemaValue } from './schema.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  validateModuleRegistry,
  describeRegistry
} from './registry.mjs';
import {
  buildInstancePlan,
  validateInstancePlan
} from './instances.mjs';
import {
  validateRoutes,
  validateLinkSet
} from './routes.mjs';
import { validateSpecAssets } from './assets.mjs';
import {
  VALIDATOR_VERSION,
  classifyRequestedVersion
} from './version.mjs';

export const SITE_SPEC_VALIDATION_SCHEMA = 'launch-and-own/site-spec-validation';
export const SITE_SPEC_VALIDATION_VERSION = VALIDATOR_VERSION;
export const VALIDATION_MODES = Object.freeze(['legacy-passthrough', 'typed-validated', 'unsupported']);
export const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeSpecText(value) {
  return String(value).trim().replace(/\s+/g, ' ');
}

function createCollector() {
  const errors = [];
  const seen = new Set();
  return {
    errors,
    push(error) {
      const key = [
        error.code,
        error.path,
        error.field ?? '',
        error.moduleIndex ?? '',
        error.moduleId ?? '',
        error.page ?? ''
      ].join('|');
      if (seen.has(key)) return;
      seen.add(key);
      errors.push(error);
    }
  };
}

function baseResult({
  ok,
  specVersion,
  mode,
  compatible,
  legacy = false,
  renderer = null,
  registry = null,
  normalized = null,
  modules = [],
  pages = [],
  routePlan = null,
  instancePlan = null,
  linkResults = [],
  errors = []
}) {
  return Object.freeze({
    schema: SITE_SPEC_VALIDATION_SCHEMA,
    version: SITE_SPEC_VALIDATION_VERSION,
    ok,
    specVersion,
    mode,
    compatible,
    legacy,
    renderer,
    registry,
    normalized,
    modules: Object.freeze(modules),
    pages: Object.freeze(pages),
    routePlan,
    instancePlan,
    linkResults: Object.freeze(linkResults),
    errors: Object.freeze(errors)
  });
}

export function validateSiteSpec(input, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const basePath = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : 'spec';
  const collector = createCollector();
  const push = error => collector.push(error);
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
  const finish = (ok, specVersion, mode, compatible, extras = {}) => baseResult({
    ok,
    specVersion,
    mode,
    compatible,
    errors: collector.errors,
    ...extras
  });

  const registryInput = Object.hasOwn(opts, 'registry') ? opts.registry : DEFAULT_MODULE_REGISTRY;
  const registryValidation = validateModuleRegistry(registryInput);
  if (!registryValidation.ok) {
    for (const error of registryValidation.errors) push(error);
    return finish(false, null, 'unsupported', false, {});
  }
  const registry = registryInput;
  const registrySummary = describeRegistry(registry);

  const versionResult = classifyRequestedVersion(input);
  if (!versionResult.ok) {
    for (const error of versionResult.errors) {
      push(makeError({
        ...error,
        path: error.path ? basePath + '.' + error.path : basePath
      }));
    }
    return finish(false, versionResult.version, 'unsupported', false, {
      registry: registrySummary
    });
  }
  if (versionResult.version === 1) {
    return finish(true, 1, 'legacy-passthrough', true, {
      legacy: true,
      renderer: versionResult.renderer,
      registry: registrySummary
    });
  }

  // v2 typed validation.
  if (!isPlainObject(input)) {
    pushSpec('invalid_spec', null, 'v2 site spec must be an object');
    return finish(false, 2, 'typed-validated', true, { registry: registrySummary });
  }

  for (const key of Object.keys(input)) {
    if (!SITE_SPEC_V2_ALLOWED_KEYS.includes(key)) {
      pushSpec('unknown_field', key, 'Unknown v2 site spec field: ' + safeLabel(key));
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
    const normalized = normalizeSpecText(input.name);
    if (!normalized) {
      pushSpec('name_required', 'name', 'Business name is required');
      nameError = true;
    }
    if (normalized.length > 80) {
      pushSpec('name_too_long', 'name', 'Business name must be 1-80 characters (found ' + normalized.length + ')');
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
    nameValue = normalized;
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
      pushSpec(
        field + '_too_long',
        field,
        field + ' must be at most ' + maxChars + ' characters (found ' + normalized.length + ')'
      );
    }
    const checked = validateSafeText(raw, {
      path: field,
      allowEmpty: true,
      maxChars
    });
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
        if (!normalized) {
          pushSpec('service_empty', field, 'Service at ' + field + ' must not be blank');
        }
        if (normalized.length > 85) {
          pushSpec('service_too_long', field, 'Service at ' + field + ' must be at most 85 characters');
        }
        const checked = validateSafeText(service, {
          path: field,
          allowEmpty: false,
          minChars: 1,
          maxChars: 85
        });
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
      const normalized = normalizeSpecText(input.contactEmail);
      if (normalized.length > 254) {
        pushSpec('contact_email_too_long', 'contactEmail', 'Contact email must be at most 254 characters');
      }
      if (normalized && !EMAIL_PATTERN.test(normalized)) {
        pushSpec('contact_email_invalid', 'contactEmail', 'Contact email is not a valid email address');
      }
      const checked = validateEmailAddress(input.contactEmail, {
        path: 'contactEmail',
        maxChars: 254,
        allowEmpty: true
      });
      for (const entry of checked.errors) {
        if (['invalid_email', 'email_too_long', 'email_required'].includes(entry.code)) continue;
        push(makeError({
          code: entry.code,
          message: 'contactEmail: ' + entry.message,
          path: basePath + '.contactEmail',
          field: 'contactEmail'
        }));
      }
      contactEmailValue = normalized;
    }
  }

  let presetValue = null;
  let presetDef = null;
  if (typeof input.preset !== 'string' || !Object.hasOwn(PRESETS, input.preset)) {
    pushSpec(
      'unknown_preset',
      'preset',
      'Preset must be one of: ' + PRESET_IDS.join(', ') + ' (received ' + describeValue(input.preset) + ')'
    );
  } else {
    presetValue = input.preset;
    presetDef = PRESETS[presetValue];
  }

  let colorModeValue = presetDef ? presetDef.defaultColorMode : null;
  if (input.colorMode !== undefined) {
    if (!COLOR_MODES.includes(input.colorMode)) {
      pushSpec(
        'unsupported_color_mode',
        'colorMode',
        'Color mode must be one of: ' + COLOR_MODES.join(', ') + ' (received ' + describeValue(input.colorMode) + ')'
      );
    } else {
      colorModeValue = input.colorMode;
    }
  }

  let densityValue = presetDef ? presetDef.defaultDensity : null;
  if (input.density !== undefined) {
    if (!DENSITY_MODES.includes(input.density)) {
      pushSpec(
        'unsupported_density',
        'density',
        'Density must be one of: ' + DENSITY_MODES.join(', ') + ' (received ' + describeValue(input.density) + ')'
      );
    } else {
      densityValue = input.density;
    }
  }

  let layoutValue = null;
  const rawLayout = input.layout ?? 'single-page';
  if (!ROUTE_RULES.allowedLayouts.includes(rawLayout)) {
    pushSpec(
      'unsupported_layout',
      'layout',
      'Layout must be one of: ' + ROUTE_RULES.allowedLayouts.join(', ') + ' (received ' + describeValue(rawLayout) + ')'
    );
  } else {
    layoutValue = rawLayout;
  }

  const resolved = [];
  if (!Array.isArray(input.modules) || input.modules.length === 0) {
    pushSpec('modules_required', 'modules', 'v2 spec requires a non-empty modules array');
  } else {
    if (input.modules.length > MODULE_RULES.maxModulesPerSpec) {
      pushSpec(
        'too_many_modules',
        'modules',
        'At most ' + MODULE_RULES.maxModulesPerSpec + ' modules are allowed (found ' + input.modules.length + ')'
      );
    }
    input.modules.forEach((entry, index) => {
      const local = 'modules[' + index + ']';
      if (!isPlainObject(entry)) {
        push(makeError({
          code: 'invalid_module_entry',
          message: 'Module entry at ' + local + ' must be an object { id, page? }',
          path: basePath + '.' + local,
          field: local,
          moduleIndex: index
        }));
        return;
      }
      const rawId = entry.id;
      const rawIdLabel = typeof rawId === 'string' ? rawId : null;
      const registered = typeof rawId === 'string' && MODULE_ID_PATTERN.test(rawId) && registry.has(rawId)
        ? registry.get(rawId)
        : null;
      const defaultPageHint = registered ? registered.defaultPage : null;
      const rawPageValue = entry.page ?? defaultPageHint;
      const validPageHint = typeof rawPageValue === 'string' &&
        (rawPageValue === 'all' || PAGE_IDS.includes(rawPageValue))
        ? rawPageValue
        : null;
      const unknownFieldPage = registered
        ? (registered.kind === 'shell' ? 'all' : (PAGE_IDS.includes(rawPageValue) ? rawPageValue : null))
        : validPageHint;
      for (const key of Object.keys(entry)) {
        if (!['id', 'page'].includes(key)) {
          push(makeError({
            code: 'unknown_module_field',
            message: 'Unknown module field "' + safeLabel(key) + '" at ' + local,
            path: basePath + '.' + local + '.' + key,
            field: key,
            page: unknownFieldPage,
            moduleIndex: index,
            moduleId: rawIdLabel
          }));
        }
      }
      if (!registered) {
        push(makeError({
          code: 'unknown_module_id',
          message: 'Module ' + (typeof rawId === 'string' ? safeLabel(rawId) : describeValue(rawId)) +
            ' at ' + local + ' is not registered. Only registered modules can be used.',
          path: basePath + '.' + local + '.id',
          field: 'id',
          page: typeof entry.page === 'string' && (entry.page === 'all' || PAGE_IDS.includes(entry.page)) ? entry.page : null,
          moduleIndex: index,
          moduleId: rawIdLabel,
          hint: 'Register reviewed module descriptors with createModuleRegistry or extendModuleRegistry.'
        }));
        return;
      }
      const descriptor = registered;
      if (entry.page !== undefined && typeof entry.page !== 'string') {
        push(makeError({
          code: 'invalid_module_page',
          message: 'Module page at ' + local + ' must be a string',
          path: basePath + '.' + local + '.page',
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
          path: basePath + '.' + local + '.id',
          field: 'id',
          page: contextPage,
          moduleIndex: index,
          moduleId: rawId,
          hint: 'Preset ' + presetValue + ' supports: ' + PRESETS[presetValue].supportedModuleIds.join(', ')
        }));
      }
      if (descriptor.kind === 'shell') {
        if (page !== 'all') {
          push(makeError({
            code: 'shell_page_must_be_all',
            message: 'Shell module ' + rawId + ' at ' + local + ' must use page "all" (received ' + describeValue(page) + ')',
            path: basePath + '.' + local + '.page',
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
            path: basePath + '.' + local + '.page',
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
            path: basePath + '.' + local + '.page',
            field: 'page',
            page,
            moduleIndex: index,
            moduleId: rawId,
            hint: 'Use layout "multi-page" or assign this module to page "index".'
          }));
        }
      }
      resolved.push({ index, id: rawId, descriptor, page, entryPath: local });
    });
  }

  const moduleContextPage = item => item.descriptor.kind === 'shell' ? 'all' : item.page;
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
        page: moduleContextPage(first),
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
        page: moduleContextPage(last),
        moduleIndex: last.index,
        moduleId: last.id
      }));
    }
  }
  const seenModuleKeys = new Set();
  for (const item of resolved) {
    const key = item.id + '@' + item.page;
    if (seenModuleKeys.has(key)) {
      push(makeError({
        code: 'duplicate_module',
        message: 'Duplicate module ' + item.id + ' on page ' + item.page + ' at modules[' + item.index + ']',
        path: basePath + '.modules[' + item.index + ']',
        field: 'module',
        page: moduleContextPage(item),
        moduleIndex: item.index,
        moduleId: item.id
      }));
    }
    seenModuleKeys.add(key);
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
    if (pageEntries.length > MODULE_RULES.maxContentModulesPerPage) {
      push(makeError({
        code: 'too_many_page_modules',
        message: 'Page "' + page + '" has ' + pageEntries.length + ' content modules; at most ' +
          MODULE_RULES.maxContentModulesPerPage + ' are allowed',
        path: basePath + '.modules',
        field: 'modules',
        page
      }));
    }
    const familyCounts = new Map();
    for (const item of pageEntries) {
      const count = (familyCounts.get(item.descriptor.family) ?? 0) + 1;
      familyCounts.set(item.descriptor.family, count);
      if (count > MODULE_RULES.maxFamilyPerPage) {
        push(makeError({
          code: 'duplicate_module_family_on_page',
          message: 'Only one ' + item.descriptor.family + ' module is allowed on page "' + page +
            '"; found ' + item.id + ' at modules[' + item.index + ']',
          path: basePath + '.modules[' + item.index + '].id',
          field: 'id',
          page,
          moduleIndex: item.index,
          moduleId: item.id
        }));
      }
    }
    const heroIndex = pageEntries.findIndex(item =>
      item.descriptor.family === 'hero' || item.descriptor.order === 'first-content'
    );
    if (heroIndex > 0) {
      const item = pageEntries[heroIndex];
      push(makeError({
        code: 'hero_must_be_first_content',
        message: 'Hero module ' + item.id + ' must be the first content module on page "' + page +
          '" (found at position ' + (heroIndex + 1) + ')',
        path: basePath + '.modules[' + item.index + ']',
        field: 'module',
        page,
        moduleIndex: item.index,
        moduleId: item.id
      }));
    }
    const contactIndex = pageEntries.findIndex(item =>
      item.descriptor.family === 'contact' || item.descriptor.order === 'last-content'
    );
    if (contactIndex >= 0 && contactIndex !== pageEntries.length - 1) {
      const item = pageEntries[contactIndex];
      push(makeError({
        code: 'contact_must_be_last_content',
        message: 'Contact module ' + item.id + ' must be the last content module on page "' + page + '"',
        path: basePath + '.modules[' + item.index + ']',
        field: 'module',
        page,
        moduleIndex: item.index,
        moduleId: item.id
      }));
    }
    const ctaIndex = pageEntries.findIndex(item =>
      item.descriptor.family === 'cta' || item.descriptor.order === 'after-hero-before-contact'
    );
    if (ctaIndex >= 0) {
      const item = pageEntries[ctaIndex];
      if (heroIndex >= 0 && ctaIndex < heroIndex) {
        push(makeError({
          code: 'cta_order_invalid',
          message: 'CTA module ' + item.id + ' must follow the hero on page "' + page + '"',
          path: basePath + '.modules[' + item.index + ']',
          field: 'module',
          page,
          moduleIndex: item.index,
          moduleId: item.id
        }));
      }
      if (contactIndex >= 0 && ctaIndex > contactIndex) {
        push(makeError({
          code: 'cta_order_invalid',
          message: 'CTA module ' + item.id + ' must precede contact on page "' + page + '"',
          path: basePath + '.modules[' + item.index + ']',
          field: 'module',
          page,
          moduleIndex: item.index,
          moduleId: item.id
        }));
      }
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
          page: moduleContextPage(item),
          moduleIndex: item.index,
          moduleId: item.id
        }));
      } else {
        push(makeError({
          code: 'missing_content_dependency',
          message: 'Module ' + item.id + ' at modules[' + item.index + '] requires non-empty spec.' + requiredField,
          path: basePath + '.' + requiredField,
          field: requiredField,
          page: moduleContextPage(item),
          moduleIndex: item.index,
          moduleId: item.id
        }));
      }
    }
  }

  const moduleResults = new Map();
  const moduleList = [];
  for (const item of resolved) {
    const descriptor = item.descriptor;
    const contextPage = moduleContextPage(item);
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
      if (fieldName === 'contactForm' || sourceName === 'contactForm') {
        if (opts.contactForm !== undefined) propsRaw[fieldName] = opts.contactForm;
        continue;
      }
      let value;
      if (Object.hasOwn(input, sourceName)) value = input[sourceName];
      else if (sourceName === 'services') value = [];
      else if (sourceName === 'contactEmail') value = '';
      else value = undefined;
      if (value !== undefined) propsRaw[fieldName] = value;
    }
    const validated = validateSchemaValue(descriptor.propSchema, propsRaw, {
      path: basePath + '.modules[' + item.index + '].props',
      context: { page: contextPage, moduleIndex: item.index, moduleId: item.id }
    });
    for (const error of validated.errors) push(error);
    for (const finding of validateNoSecrets(propsRaw, { path: 'props' }).errors) {
      const relative = finding.path === 'props' ? null : finding.path.startsWith('props.') ? finding.path.slice(6) : finding.path;
      const field = relative ?? 'props';
      push(makeError({
        code: finding.code,
        message: finding.message,
        path: basePath + '.modules[' + item.index + '].props' + (relative ? '.' + relative : ''),
        field,
        page: contextPage,
        moduleIndex: item.index,
        moduleId: item.id
      }));
    }
    const result = Object.freeze({
      index: item.index,
      id: item.id,
      page: item.page,
      family: descriptor.family,
      kind: descriptor.kind,
      schemaVersion: descriptor.propSchema.version,
      registered: true,
      props: validated.values
    });
    moduleResults.set(item.index, result);
    moduleList.push(result);
  }

  const attachmentItem = resolved.find(item => item.descriptor.requires.attachment === 'contactForm');
  if (attachmentItem) {
    const attachment = validateContactFormAttachment(opts.contactForm, { path: 'contactForm' });
    for (const entry of attachment.errors) {
      push(makeError({
        code: entry.code,
        message: entry.message,
        path: basePath + '.' + entry.path,
        field: entry.path,
        page: moduleContextPage(attachmentItem),
        moduleIndex: attachmentItem.index,
        moduleId: attachmentItem.id
      }));
    }
  }

  const specAssets = validateSpecAssets(input, { path: basePath });
  for (const error of specAssets.errors) push(error);

  let routePlan = null;
  if (layoutValue) {
    const routeValidation = validateRoutes(layoutValue);
    routePlan = routeValidation.plan;
    for (const error of routeValidation.errors) {
      push(makeError({
        ...error,
        path: basePath + '.' + (error.path || 'routePlan')
      }));
    }
  }

  const pages = routePlan
    ? routePlan.pages.map(route => {
      const pageModules = resolved
        .filter(item => item.descriptor.kind === 'content' && item.page === route.page)
        .map(item => Object.freeze({
          index: item.index,
          id: item.id,
          page: item.page,
          family: item.descriptor.family,
          props: moduleResults.get(item.index)?.props ?? Object.freeze({})
        }));
      return Object.freeze({
        page: route.page,
        routeId: route.routeId,
        path: route.filePath,
        urlPath: route.urlPath,
        urlAliases: route.urlAliases,
        modules: Object.freeze(pageModules)
      });
    })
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
      !collector.errors.some(error => [
        'unknown_module_id',
        'invalid_module_entry',
        'invalid_module_page',
        'unknown_module_page',
        'shell_page_must_be_all'
      ].includes(error.code))) {
      try {
        const plan = buildInstancePlan(input, { scopeKey: opts.scopeKey, registry });
        const planValidation = validateInstancePlan(plan, {
          spec: input,
          scopeKey: opts.scopeKey,
          registry
        });
        for (const error of planValidation.errors) push(error);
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
    for (const error of linkValidation.errors) push(error);
    linkResults = [...linkValidation.results];
  }

  const normalized = redactSecrets({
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
    modules: Object.freeze(resolved.map(item => Object.freeze({
      id: item.id,
      page: item.page,
      props: moduleResults.get(item.index)?.props ?? Object.freeze({})
    })))
  });

  return finish(collector.errors.length === 0, 2, 'typed-validated', true, {
    registry: registrySummary,
    normalized,
    modules: moduleList,
    pages,
    routePlan,
    instancePlan,
    linkResults
  });
}

export const validateDesignSpec = validateSiteSpec;
export const validateSpec = validateSiteSpec;

export function createValidator(options = {}) {
  if (!isPlainObject(options)) throw new TypeError('createValidator options must be an object');
  for (const key of Object.keys(options)) {
    if (!['registry', 'scopeKey', 'contactForm'].includes(key)) {
      throw new TypeError('Unknown createValidator option: ' + describeValue(key));
    }
  }
  const registry = options.registry ?? DEFAULT_MODULE_REGISTRY;
  const validation = validateModuleRegistry(registry);
  if (!validation.ok) {
    const first = validation.errors[0];
    const error = new Error(first.message);
    error.code = first.code;
    error.errors = validation.errors;
    throw error;
  }
  const mergeOptions = extra => {
    const callOptions = isPlainObject(extra) ? extra : {};
    const merged = { registry: callOptions.registry ?? registry };
    const scopeKey = callOptions.scopeKey ?? options.scopeKey;
    const contactForm = callOptions.contactForm ?? options.contactForm;
    if (scopeKey !== undefined) merged.scopeKey = scopeKey;
    if (contactForm !== undefined) merged.contactForm = contactForm;
    if (callOptions.links !== undefined) merged.links = callOptions.links;
    if (callOptions.path !== undefined) merged.path = callOptions.path;
    return merged;
  };
  return Object.freeze({
    schema: 'launch-and-own/site-spec-validator-factory',
    version: VALIDATOR_VERSION,
    registry: describeRegistry(registry),
    validate(input, extra = {}) {
      return validateSiteSpec(input, mergeOptions(extra));
    },
    validateLinks(links, extra = {}) {
      const callOptions = isPlainObject(extra) ? extra : {};
      const base = mergeOptions(callOptions);
      return validateLinkSet(links, {
        spec: callOptions.spec ?? null,
        plan: callOptions.plan ?? null,
        layout: callOptions.layout ?? callOptions.spec?.layout ?? null,
        basePath: callOptions.basePath ?? 'links'
      });
    }
  });
}
