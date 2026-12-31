// WS25 onboarding/business brief validation and normalization.
//
// Accepts the existing manual onboarding fields (name, tagline, about,
// services as newline text or array, contactEmail, legacy theme) and the
// optional AI brief description. Produces only inert normalized data and
// explicit structured errors. Never calls a provider, never mutates input and
// never echoes unsafe or secret caller values in errors.

import {
  PRESETS,
  PRESET_IDS,
  COLOR_MODES,
  DENSITY_MODES,
  MODULE_ID_PATTERN
} from '../../../../src/ws2-define/index.mjs';
import {
  validateSafeText,
  validateEmailAddress
} from '../../../../src/ws3-define/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  registryDigest
} from '../ws5-implement/index.mjs';
import { containsFunction, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  WS25_BRIEF_SCHEMA,
  WS25_BRIEF_VERSION,
  WS25_BRIEF_ALLOWED_KEYS,
  WS25_LIMITS,
  WS25_LEGACY_THEME_MAP,
  WS25_MODULE_ALLOWED_KEYS,
  WS25_REGISTRY_POLICY,
  WS25_SUPPORTED_LAYOUTS,
  WS25_ERROR_CODES
} from './contract.js';
import { formatWs25Errors, makeWs25Error } from './errors.js';

const EXTRA_SECRET = /(?:\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bcf(?:at|ut|k)_[A-Za-z0-9_-]{8,}|\bv1\.0-[0-9a-f]{24}-|\b0x4AAAAAAA|\bsk-[A-Za-z0-9]{16,}|\bAKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._-]{20,})/;
const LABELLED_SECRET = /\b(?:token|secret|password|api[_-]?key)\s*[:=]/i;
const EXTRA_UNSAFE = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]|\b(?:javascript|vbscript|data|file)\s*:|^\s*\/\//i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function normalizeText(value) {
  return value.trim().replace(/\s+/g, ' ');
}

function scanValue(value, path, push) {
  if (EXTRA_SECRET.test(value) || LABELLED_SECRET.test(value)) {
    push(WS25_ERROR_CODES.secretDetected, path, 'Credential-like content is not allowed');
    return false;
  }
  if (EXTRA_UNSAFE.test(value)) {
    push(WS25_ERROR_CODES.unsafeContent, path, 'Unsafe markup, control characters or executable content are not allowed');
    return false;
  }
  return true;
}

function safeText(value, path, maxChars, { required = false, push }) {
  const extra = { path, maxChars };
  if (!required) extra.allowEmpty = true;
  const checked = validateSafeText(value, extra);
  for (const entry of checked.errors) {
    if (entry.code === 'secret_detected') {
      push(WS25_ERROR_CODES.secretDetected, path, 'Secret-like content is not allowed');
    } else if (entry.code === 'text_required') {
      push(WS25_ERROR_CODES.nameRequired, path, 'A value is required');
    } else if (entry.code === 'text_too_long') {
      push(path === 'name' ? WS25_ERROR_CODES.nameTooLong : WS25_ERROR_CODES.unsafeContent, path, 'Text is too long');
    } else {
      push(WS25_ERROR_CODES.unsafeContent, path, 'Unsafe content is not allowed');
    }
  }
  scanValue(checked.value, path, push);
  return checked.value;
}

function normalizeBrief(input, registry = DEFAULT_MODULE_REGISTRY) {
  const errors = [];
  const push = (code, path, message) => {
    if (errors.some(entry => entry.code === code && entry.path === path)) return;
    errors.push(makeWs25Error({ code, path, message }));
  };
  const finish = (normalized, provided) => ({
    normalized: normalized ? freezeDeep(normalized) : null,
    provided: provided ? freezeDeep(provided) : null,
    errors
  });

  if (input === undefined || input === null) {
    push(WS25_ERROR_CODES.briefRequired, '', 'An onboarding/business brief object is required');
    return finish(null, null);
  }
  if (!isPlainObject(input)) {
    push(WS25_ERROR_CODES.invalidBrief, '', 'Brief must be a plain JSON object');
    return finish(null, null);
  }
  if (containsFunction(input)) {
    push(WS25_ERROR_CODES.callbackNotAccepted, '', 'Brief must contain structured data only; callback-like values are not accepted');
    return finish(null, null);
  }
  for (const key of Object.keys(input)) {
    if (FORBIDDEN_KEYS.has(key) || !WS25_BRIEF_ALLOWED_KEYS.includes(key)) {
      push(WS25_ERROR_CODES.unknownField, String(key).slice(0, 80), 'Unknown brief field');
    }
  }
  if (Object.hasOwn(input, 'schema') && input.schema !== WS25_BRIEF_SCHEMA) {
    push(WS25_ERROR_CODES.invalidType, 'schema', 'Brief schema must be ' + WS25_BRIEF_SCHEMA);
  }
  if (Object.hasOwn(input, 'version') && input.version !== WS25_BRIEF_VERSION) {
    push(WS25_ERROR_CODES.invalidType, 'version', 'Brief version must be ' + WS25_BRIEF_VERSION);
  }
  if (Object.hasOwn(input, 'source')) {
    if (input.source === 'imported-zip') {
      push(WS25_ERROR_CODES.importedZipSeparate, 'source',
        'Imported ZIP remains on its existing separate path and is never converted by the native site-spec adapter');
    } else if (input.source !== 'site-spec') {
      push(WS25_ERROR_CODES.unknownSource, 'source', 'Brief source must be "site-spec"');
    }
  }

  // name: required plain text, 1-80 characters.
  let name = '';
  if (input.name === undefined || input.name === null || input.name === '') {
    push(WS25_ERROR_CODES.nameRequired, 'name', 'Business or website name is required');
  } else if (typeof input.name !== 'string') {
    push(WS25_ERROR_CODES.invalidType, 'name', 'Business or website name must be text');
  } else {
    name = normalizeText(input.name);
    if (!name) push(WS25_ERROR_CODES.nameRequired, 'name', 'Business or website name is required');
    else if (name.length > WS25_LIMITS.nameMaxChars) {
      push(WS25_ERROR_CODES.nameTooLong, 'name',
        'Business or website name must be 1-' + WS25_LIMITS.nameMaxChars + ' characters');
    } else {
      name = safeText(name, 'name', WS25_LIMITS.nameMaxChars, { required: true, push });
    }
  }

  // description: optional manual brief text; required only for AI drafting.
  let description = '';
  if (input.description !== undefined && input.description !== null) {
    if (typeof input.description !== 'string') {
      push(WS25_ERROR_CODES.invalidType, 'description', 'Business description must be text');
    } else {
      description = normalizeText(input.description);
      if (description.length > WS25_LIMITS.descriptionMaxChars) {
        push(WS25_ERROR_CODES.descriptionTooLong, 'description',
          'Business description must be at most ' + WS25_LIMITS.descriptionMaxChars + ' characters');
      } else if (description.length > 0) {
        description = safeText(description, 'description', WS25_LIMITS.descriptionMaxChars, { push });
      }
    }
  }

  const provided = {
    tagline: Object.hasOwn(input, 'tagline'),
    about: Object.hasOwn(input, 'about'),
    services: Object.hasOwn(input, 'services')
  };

  let tagline;
  if (provided.tagline) {
    if (typeof input.tagline !== 'string') {
      push(WS25_ERROR_CODES.invalidType, 'tagline', 'Homepage headline must be text');
    } else {
      tagline = normalizeText(input.tagline);
      if (tagline.length > WS25_LIMITS.taglineMaxChars) {
        push(WS25_ERROR_CODES.taglineTooLong, 'tagline',
          'Homepage headline must be at most ' + WS25_LIMITS.taglineMaxChars + ' characters');
      } else {
        tagline = safeText(tagline, 'tagline', WS25_LIMITS.taglineMaxChars, { push });
      }
    }
  }

  let about;
  if (provided.about) {
    if (typeof input.about !== 'string') {
      push(WS25_ERROR_CODES.invalidType, 'about', 'About text must be text');
    } else {
      about = normalizeText(input.about);
      if (about.length > WS25_LIMITS.aboutMaxChars) {
        push(WS25_ERROR_CODES.aboutTooLong, 'about',
          'About text must be at most ' + WS25_LIMITS.aboutMaxChars + ' characters');
      } else {
        about = safeText(about, 'about', WS25_LIMITS.aboutMaxChars, { push });
      }
    }
  }

  let services;
  if (provided.services) {
    let rawServices = input.services;
    if (typeof rawServices === 'string') {
      rawServices = rawServices.split(/[\r\n]+/).map(entry => entry.trim()).filter(Boolean);
    }
    if (!Array.isArray(rawServices)) {
      push(WS25_ERROR_CODES.servicesInvalidType, 'services', 'Services must be an array of text labels or newline-separated text');
    } else if (rawServices.length > WS25_LIMITS.servicesMaxItems) {
      push(WS25_ERROR_CODES.servicesTooMany, 'services',
        'Provide up to ' + WS25_LIMITS.servicesMaxItems + ' services');
    } else {
      services = [];
      rawServices.forEach((entry, index) => {
        const path = 'services[' + index + ']';
        if (typeof entry !== 'string') {
          push(WS25_ERROR_CODES.servicesInvalidType, path, 'Each service must be text');
          return;
        }
        const text = normalizeText(entry);
        if (!text) {
          push(WS25_ERROR_CODES.serviceEmpty, path, 'Service text must not be blank');
          return;
        }
        if (text.length > WS25_LIMITS.serviceMaxChars) {
          push(WS25_ERROR_CODES.serviceTooLong, path,
            'Each service must be at most ' + WS25_LIMITS.serviceMaxChars + ' characters');
          return;
        }
        const cleaned = safeText(text, path, WS25_LIMITS.serviceMaxChars, { required: true, push });
        services.push(cleaned);
      });
    }
  }

  let contactEmail = '';
  if (input.contactEmail !== undefined && input.contactEmail !== null) {
    if (typeof input.contactEmail !== 'string') {
      push(WS25_ERROR_CODES.invalidType, 'contactEmail', 'Contact email must be text');
    } else {
      contactEmail = normalizeText(input.contactEmail);
      const checked = validateEmailAddress(contactEmail, {
        path: 'contactEmail',
        maxChars: WS25_LIMITS.contactEmailMaxChars,
        allowEmpty: true
      });
      for (const entry of checked.errors) {
        if (entry.code === 'secret_detected') {
          push(WS25_ERROR_CODES.secretDetected, 'contactEmail', 'Secret-like content is not allowed');
        } else {
          push(WS25_ERROR_CODES.contactEmailInvalid, 'contactEmail',
            'Enter a valid contact email or leave it blank');
        }
      }
      if (contactEmail && checked.errors.length === 0) scanValue(contactEmail, 'contactEmail', push);
    }
  }

  // Color theme / preset / mode / density / layout.
  let theme;
  if (input.theme !== undefined && input.theme !== null) {
    if (typeof input.theme !== 'string' || !Object.hasOwn(WS25_LEGACY_THEME_MAP, input.theme)) {
      push(WS25_ERROR_CODES.unknownTheme, 'theme',
        'Theme must be one of: ' + Object.keys(WS25_LEGACY_THEME_MAP).join(', '));
    } else {
      theme = input.theme;
    }
  }
  let presetInput;
  if (input.preset !== undefined && input.preset !== null) {
    if (typeof input.preset !== 'string' || !PRESET_IDS.includes(input.preset)) {
      push(WS25_ERROR_CODES.unsupportedPreset, 'preset', 'Preset must be one of: ' + PRESET_IDS.join(', '));
    } else {
      presetInput = input.preset;
    }
  }
  let colorModeInput;
  if (input.colorMode !== undefined && input.colorMode !== null) {
    if (typeof input.colorMode !== 'string' || !COLOR_MODES.includes(input.colorMode)) {
      push(WS25_ERROR_CODES.unsupportedColorMode, 'colorMode', 'Color mode must be one of: ' + COLOR_MODES.join(', '));
    } else {
      colorModeInput = input.colorMode;
    }
  }
  let densityInput;
  if (input.density !== undefined && input.density !== null) {
    if (typeof input.density !== 'string' || !DENSITY_MODES.includes(input.density)) {
      push(WS25_ERROR_CODES.unsupportedDensity, 'density', 'Density must be one of: ' + DENSITY_MODES.join(', '));
    } else {
      densityInput = input.density;
    }
  }
  let layout = 'single-page';
  if (input.layout !== undefined && input.layout !== null) {
    if (typeof input.layout !== 'string' || !WS25_SUPPORTED_LAYOUTS.includes(input.layout)) {
      push(WS25_ERROR_CODES.unsupportedLayout, 'layout',
        'Only single-page layout is supported by this approved offline adapter; multi-page and imported ZIP paths stay on their existing separate paths');
    } else {
      layout = input.layout;
    }
  }

  let modules = null;
  if (input.modules !== undefined && input.modules !== null) {
    if (!Array.isArray(input.modules)) {
      push(WS25_ERROR_CODES.modulesInvalidType, 'modules', 'Modules must be an array of { id, page? } selections');
    } else {
      modules = [];
      input.modules.forEach((entry, index) => {
        const base = 'modules[' + index + ']';
        if (!isPlainObject(entry)) {
          push(WS25_ERROR_CODES.moduleEntryInvalid, base, 'Each module selection must be a plain object { id, page? }');
          return;
        }
        for (const key of Object.keys(entry)) {
          if (FORBIDDEN_KEYS.has(key) || !WS25_MODULE_ALLOWED_KEYS.includes(key)) {
            push(WS25_ERROR_CODES.moduleFieldNotAllowed, base + '.' + String(key).slice(0, 80),
              'Module selection allows only id and page');
            return;
          }
        }
        if (typeof entry.id !== 'string' || !MODULE_ID_PATTERN.test(entry.id)) {
          push(WS25_ERROR_CODES.moduleNotRegistered, base + '.id', 'Module id must match <family>.<variant>');
          return;
        }
        if (entry.id === 'contact.form' || WS25_REGISTRY_POLICY.excludedModules.includes(entry.id)) {
          push(WS25_ERROR_CODES.moduleNotApproved, base + '.id',
            'Module is outside the approved offline static-only adapter scope');
          return;
        }
        if (!registry.has(entry.id)) {
          push(WS25_ERROR_CODES.moduleNotRegistered, base + '.id',
            'Module is not registered in the approved default module registry');
          return;
        }
        if (entry.page !== undefined && typeof entry.page !== 'string') {
          push(WS25_ERROR_CODES.invalidType, base + '.page', 'Module page must be text');
          return;
        }
        modules.push(entry.page === undefined ? { id: entry.id } : { id: entry.id, page: entry.page });
      });
    }
  }

  const mapped = theme ? WS25_LEGACY_THEME_MAP[theme] : null;
  const preset = presetInput ?? mapped?.preset ?? 'fieldnote';
  const presetDef = PRESETS[preset];
  const colorMode = colorModeInput ?? mapped?.colorMode ?? presetDef.defaultColorMode;
  const density = densityInput ?? presetDef.defaultDensity;

  if (errors.length > 0) return finish(null, provided);
  const normalized = {
    schema: WS25_BRIEF_SCHEMA,
    version: WS25_BRIEF_VERSION,
    source: 'site-spec',
    name,
    description,
    contactEmail,
    theme: theme ?? null,
    preset,
    colorMode,
    density,
    layout,
    modules
  };
  if (provided.tagline) normalized.tagline = tagline;
  if (provided.about) normalized.about = about;
  if (provided.services) normalized.services = services ?? [];
  return finish(normalized, provided);
}

export function validateBusinessBrief(input) {
  const result = normalizeBrief(input);
  return freezeDeep({
    schema: 'launch-and-own/ws25-brief-validation',
    version: 1,
    ok: result.errors.length === 0,
    normalized: result.normalized,
    provided: result.provided,
    errors: result.errors,
    formattedErrors: formatWs25Errors(result.errors)
  });
}

export function resolveDefaultModules(preset, services = [], registry = DEFAULT_MODULE_REGISTRY) {
  const presetModules = PRESETS[preset]?.defaultModules ?? [];
  return presetModules
    .filter(id => id !== 'contact.form' && !WS25_REGISTRY_POLICY.excludedModules.includes(id))
    .filter(id => {
      const descriptor = registry.get(id);
      if (!descriptor) return false;
      const required = Array.isArray(descriptor.requires?.contentFields)
        ? descriptor.requires.contentFields
        : [];
      if (required.includes('services') && services.length === 0) return false;
      return true;
    })
    .map(id => ({ id }));
}

export function normalizeBriefForAdapter(input, registry = DEFAULT_MODULE_REGISTRY) {
  return normalizeBrief(input, registry);
}

export function isApprovedRegistry(registry) {
  try {
    return registry?.schema === 'launch-and-own/module-registry' &&
      registry.id === DEFAULT_MODULE_REGISTRY.id &&
      registry.digest === DEFAULT_MODULE_REGISTRY.digest &&
      registryDigest(registry) === registryDigest(DEFAULT_MODULE_REGISTRY);
  } catch {
    return false;
  }
}
