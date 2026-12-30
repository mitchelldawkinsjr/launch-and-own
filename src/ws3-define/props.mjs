// WS3-DEFINE typed props contract for the 14 WS2 module variants (hub #313,
// work thread #318).
//
// Closed per-variant prop schemas only bind approved site-spec content fields
// (and a validated contactForm attachment for contact.form). Modules never
// accept arbitrary HTML, JS, classes, URLs, unknown props or secrets.
// Pure data/validators: no Node built-ins, no network, no provider calls.

import {
  MODULE_IDS,
  MODULE_VARIANT_INDEX,
  LEGACY_DEFAULTS,
  validateSiteSpecV2
} from '../ws2-define/index.mjs';
import {
  validateSafeText,
  validateEmailAddress,
  validateContactFormAttachment,
  validateNoSecrets
} from './safety.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });
const snake = value => String(value).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

export const PROP_CONTRACT_VERSION = 1;

export const PROP_TYPES = Object.freeze({
  text: Object.freeze({
    id: 'text',
    jsType: 'string',
    normalization: 'trim and collapse whitespace',
    validation: 'validateSafeText: plain text only, bounded, no HTML/JS/classes/URLs/secrets'
  }),
  textArray: Object.freeze({
    id: 'textArray',
    jsType: 'string[]',
    normalization: 'trim and collapse each item',
    validation: 'bounded array of plain-text items; blank items rejected'
  }),
  email: Object.freeze({
    id: 'email',
    jsType: 'string',
    normalization: 'trim and collapse whitespace',
    validation: 'valid public email or blank where allowed; no headers/query/control characters/secrets'
  }),
  contactForm: Object.freeze({
    id: 'contactForm',
    jsType: 'object',
    normalization: 'exact workerUrl and sitekey fields only',
    validation: 'validateContactFormAttachment: validated https://<label>.<label>.workers.dev + Turnstile sitekey'
  })
});

const field = (type, options = {}) => Object.freeze({ type, required: false, ...options });

const NAME = field('text', {
  required: true,
  minChars: 1,
  maxChars: 80,
  source: 'spec.name',
  description: 'Public business name rendered as plain escaped text.'
});
const TAGLINE = field('text', {
  maxChars: 140,
  defaultValue: LEGACY_DEFAULTS.tagline,
  source: 'spec.tagline',
  description: 'Short headline rendered as plain escaped text.'
});
const ABOUT = field('text', {
  maxChars: 650,
  defaultValue: LEGACY_DEFAULTS.about,
  source: 'spec.about',
  description: 'About copy rendered as plain escaped text.'
});
const SERVICES = field('textArray', {
  required: true,
  minItems: 1,
  maxItems: 6,
  itemMinChars: 1,
  itemMaxChars: 85,
  source: 'spec.services',
  description: 'Up to six plain-text service names.'
});
const CONTACT_EMAIL = field('email', {
  allowEmpty: true,
  maxChars: 254,
  source: 'spec.contactEmail',
  description: 'Optional public business email, rendered only as a validated mailto or safe placeholder.'
});
const CONTACT_FORM = field('contactForm', {
  required: true,
  source: 'validated attached contactForm',
  description: 'Required only for contact.form; validated workerUrl plus Turnstile sitekey attachment.'
});

const schema = (moduleId, fields) => Object.freeze({
  moduleId,
  version: PROP_CONTRACT_VERSION,
  fields: Object.freeze(fields),
  fieldNames: Object.freeze(Object.keys(fields)),
  policy: 'Closed schema: unknown props are rejected and no raw HTML/JS/classes/URLs/secrets are accepted.'
});

export const MODULE_PROP_SCHEMAS = Object.freeze({
  'header.bar': schema('header.bar', { name: NAME }),
  'header.centered': schema('header.centered', { name: NAME }),
  'hero.editorial': schema('hero.editorial', { name: NAME, tagline: TAGLINE, about: ABOUT }),
  'hero.split': schema('hero.split', { name: NAME, tagline: TAGLINE, about: ABOUT }),
  'services.stack': schema('services.stack', { services: SERVICES }),
  'services.grid': schema('services.grid', { services: SERVICES }),
  'about.prose': schema('about.prose', { name: NAME, about: ABOUT }),
  'about.split': schema('about.split', { name: NAME, about: ABOUT }),
  'contact.direct': schema('contact.direct', { contactEmail: CONTACT_EMAIL }),
  'contact.form': schema('contact.form', { contactEmail: CONTACT_EMAIL, contactForm: CONTACT_FORM }),
  'cta.inline': schema('cta.inline', { tagline: TAGLINE, contactEmail: CONTACT_EMAIL }),
  'cta.band': schema('cta.band', { tagline: TAGLINE, contactEmail: CONTACT_EMAIL }),
  'footer.minimal': schema('footer.minimal', { name: NAME }),
  'footer.columns': schema('footer.columns', { name: NAME })
});

export const MODULE_PROP_SCHEMA_IDS = Object.freeze(Object.keys(MODULE_PROP_SCHEMAS));

export function findPropSchema(moduleId) {
  return Object.hasOwn(MODULE_PROP_SCHEMAS, moduleId) ? MODULE_PROP_SCHEMAS[moduleId] : null;
}

function validateOneField(name, definition, raw, path) {
  const errors = [];
  const code = snake(name);
  if (raw === undefined) {
    if (definition.required) errors.push(error(code + '_required', path, name + ' is required'));
    return { errors, value: definition.defaultValue };
  }
  if (definition.type === 'text') {
    if (typeof raw !== 'string') {
      errors.push(error(code + '_invalid_type', path, name + ' must be plain text'));
      return { errors, value: undefined };
    }
    const checked = validateSafeText(raw, {
      path,
      allowEmpty: !definition.required,
      minChars: definition.minChars ?? 0,
      maxChars: definition.maxChars ?? 100000
    });
    if (checked.errors.some(entry => entry.code === 'text_required')) {
      errors.push(error(code + '_required', path, name + ' is required'));
    }
    for (const entry of checked.errors) {
      if (entry.code === 'text_required') continue;
      if (entry.code === 'text_too_long') errors.push(error(code + '_too_long', path, name + ' is too long'));
      else if (entry.code === 'text_too_short') errors.push(error(code + '_too_short', path, name + ' is too short'));
      else errors.push(entry);
    }
    return { errors, value: checked.value };
  }
  if (definition.type === 'textArray') {
    if (!Array.isArray(raw)) {
      errors.push(error(code + '_invalid_type', path, name + ' must be an array of plain-text items'));
      return { errors, value: undefined };
    }
    if (definition.required && raw.length === 0) errors.push(error(code + '_required', path, name + ' requires at least one item'));
    if (raw.length > definition.maxItems) errors.push(error(code + '_too_many', path, name + ' has too many items'));
    const values = [];
    raw.forEach((item, index) => {
      const itemPath = path + '[' + index + ']';
      if (typeof item !== 'string') {
        errors.push(error('service_invalid_type', itemPath, 'Service must be plain text'));
        return;
      }
      const checked = validateSafeText(item, {
        path: itemPath,
        allowEmpty: false,
        minChars: definition.itemMinChars ?? 1,
        maxChars: definition.itemMaxChars ?? 85
      });
      for (const entry of checked.errors) {
        if (entry.code === 'text_required') errors.push(error('service_empty', itemPath, 'Service must not be blank'));
        else if (entry.code === 'text_too_long') errors.push(error('service_too_long', itemPath, 'Service is too long'));
        else errors.push(entry);
      }
      values.push(checked.value);
    });
    return { errors, value: Object.freeze(values) };
  }
  if (definition.type === 'email') {
    const checked = validateEmailAddress(raw, {
      path,
      maxChars: definition.maxChars ?? 254,
      allowEmpty: definition.allowEmpty === true
    });
    for (const entry of checked.errors) {
      if (entry.code === 'invalid_email') errors.push(error('contact_email_invalid', path, entry.message));
      else if (entry.code === 'email_too_long') errors.push(error('contact_email_too_long', path, entry.message));
      else if (entry.code === 'email_required') errors.push(error(code + '_required', path, entry.message));
      else errors.push(entry);
    }
    return { errors, value: checked.value };
  }
  if (definition.type === 'contactForm') {
    const checked = validateContactFormAttachment(raw, { path });
    return { errors: [...checked.errors], value: checked.value };
  }
  errors.push(error('unsupported_prop_type', path, 'Unsupported prop type: ' + definition.type));
  return { errors, value: undefined };
}

export function validateModuleProps(moduleId, props, { path = 'props' } = {}) {
  const schemaDefinition = findPropSchema(moduleId);
  if (!schemaDefinition) {
    return Object.freeze({
      ok: false,
      moduleId,
      values: Object.freeze({}),
      errors: Object.freeze([error('unknown_module_id', path, 'Unknown module id: ' + String(moduleId))])
    });
  }
  if (!props || typeof props !== 'object' || Array.isArray(props)) {
    return Object.freeze({
      ok: false,
      moduleId,
      values: Object.freeze({}),
      errors: Object.freeze([error('props_invalid', path, 'Module props must be an object')])
    });
  }
  const errors = [];
  for (const key of Object.keys(props)) {
    if (!Object.hasOwn(schemaDefinition.fields, key)) {
      errors.push(error('unknown_prop', path + '.' + key, 'Unknown/unsupported prop for ' + moduleId + ': ' + key));
    }
  }
  for (const finding of validateNoSecrets(props, { path }).errors) errors.push(finding);
  const values = {};
  for (const [name, definition] of Object.entries(schemaDefinition.fields)) {
    const result = validateOneField(name, definition, props[name], path + '.' + name);
    errors.push(...result.errors);
    if (result.value !== undefined) values[name] = result.value;
  }
  return Object.freeze({
    ok: errors.length === 0,
    moduleId,
    schemaVersion: schemaDefinition.version,
    values: Object.freeze(values),
    errors: Object.freeze(errors)
  });
}

export function resolveModuleProps(moduleId, spec, { contactForm } = {}) {
  const variant = MODULE_VARIANT_INDEX[moduleId];
  if (!variant || !spec || typeof spec !== 'object' || Array.isArray(spec)) return {};
  const schemaDefinition = findPropSchema(moduleId);
  const props = {};
  const has = key => Object.hasOwn(schemaDefinition.fields, key);
  if (has('name')) props.name = spec.name;
  if (has('tagline')) props.tagline = spec.tagline ?? LEGACY_DEFAULTS.tagline;
  if (has('about')) props.about = spec.about ?? LEGACY_DEFAULTS.about;
  if (has('services')) props.services = spec.services ?? [];
  if (has('contactEmail')) props.contactEmail = spec.contactEmail ?? '';
  if (has('contactForm') && contactForm !== undefined) props.contactForm = contactForm;
  return props;
}

function validateSpecFieldsSafety(spec) {
  const errors = [];
  const checks = [
    ['name', spec.name, { allowEmpty: false, minChars: 1, maxChars: 80 }],
    ['tagline', spec.tagline, { allowEmpty: true, maxChars: 140 }],
    ['about', spec.about, { allowEmpty: true, maxChars: 650 }]
  ];
  for (const [name, value, options] of checks) {
    if (value === undefined) continue;
    const checked = validateSafeText(value, { path: 'spec.' + name, ...options });
    errors.push(...checked.errors);
  }
  if (Array.isArray(spec.services)) {
    spec.services.forEach((service, index) => {
      if (typeof service !== 'string') return;
      const checked = validateSafeText(service, {
        path: 'spec.services[' + index + ']',
        allowEmpty: false,
        minChars: 1,
        maxChars: 85
      });
      errors.push(...checked.errors);
    });
  }
  if (typeof spec.contactEmail === 'string') {
    const checked = validateEmailAddress(spec.contactEmail, {
      path: 'spec.contactEmail',
      maxChars: 254,
      allowEmpty: true
    });
    errors.push(...checked.errors);
  }
  return errors;
}

export function validateSpecTypedProps(spec, { contactForm, path = 'spec' } = {}) {
  const errors = [];
  const specValidation = validateSiteSpecV2(spec);
  if (!specValidation.ok) {
    for (const entry of specValidation.errors) errors.push(error(entry.code, path + (entry.path ? '.' + entry.path : ''), entry.message));
    return Object.freeze({ ok: false, modules: Object.freeze([]), errors: Object.freeze(errors) });
  }
  errors.push(...validateSpecFieldsSafety(spec));
  for (const finding of validateNoSecrets(spec, { path }).errors) {
    if (!errors.some(entry => entry.code === 'secret_detected' && entry.path === finding.path)) errors.push(finding);
  }
  const modules = [];
  spec.modules.forEach((entry, index) => {
    const variant = MODULE_VARIANT_INDEX[entry.id];
    const props = resolveModuleProps(entry.id, spec, { contactForm });
    const validated = validateModuleProps(entry.id, props, { path: path + '.modules[' + index + ']' });
    errors.push(...validated.errors);
    modules.push(Object.freeze({
      index,
      id: entry.id,
      page: entry.page ?? variant.defaultPage,
      props: validated.values
    }));
  });
  return Object.freeze({
    ok: errors.length === 0,
    modules: Object.freeze(modules),
    errors: Object.freeze(errors)
  });
}

export const PROP_SCHEMA_IDS = MODULE_IDS;
