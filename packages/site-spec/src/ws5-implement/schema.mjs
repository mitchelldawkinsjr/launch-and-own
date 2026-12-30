// WS5 typed schema/validator (M2 hub #313, work thread #331).
//
// Closed typed field schemas for registered module props. Supports plain text,
// bounded text arrays, optional/required email, validated contactForm
// attachments, booleans, closed enums and bounded nested object lists. Every
// value is normalized and validated with the frozen WS3 safety helpers; unknown
// fields are rejected. Pure ESM, no Node built-ins, DOM globals or callbacks.

import {
  validateSafeText,
  validateEmailAddress,
  validateContactFormAttachment,
  validateNoSecrets
} from '../../../../src/ws3-define/index.mjs';
import { makeError, describeValue, redactSecrets, safeLabel } from './errors.mjs';

export const TYPED_SCHEMA_SCHEMA = 'launch-and-own/typed-schema';
export const TYPED_SCHEMA_VERSION = 1;

export const FIELD_TYPE_IDS = Object.freeze([
  'text',
  'textArray',
  'email',
  'contactForm',
  'boolean',
  'enum',
  'objectList'
]);

export const FIELD_TYPES = Object.freeze({
  text: Object.freeze({
    id: 'text',
    jsType: 'string',
    normalization: 'trim and collapse whitespace',
    validation: 'validateSafeText: bounded plain text; no markup, schemes, handlers, template/CSS syntax, URLs in copy or secrets'
  }),
  textArray: Object.freeze({
    id: 'textArray',
    jsType: 'string[]',
    normalization: 'trim and collapse each item',
    validation: 'bounded array of bounded plain-text items; blank items rejected'
  }),
  email: Object.freeze({
    id: 'email',
    jsType: 'string',
    normalization: 'trim and collapse whitespace',
    validation: 'valid public email or blank where allowed; no headers, query, control characters or secrets'
  }),
  contactForm: Object.freeze({
    id: 'contactForm',
    jsType: '{ workerUrl, sitekey }',
    normalization: 'exact workerUrl and sitekey fields only',
    validation: 'validateContactFormAttachment: validated https://<label>.<label>.workers.dev plus Turnstile sitekey'
  }),
  boolean: Object.freeze({
    id: 'boolean',
    jsType: 'boolean',
    normalization: 'none',
    validation: 'exact boolean only'
  }),
  enum: Object.freeze({
    id: 'enum',
    jsType: 'string',
    normalization: 'none',
    validation: 'exact member of the closed values list'
  }),
  objectList: Object.freeze({
    id: 'objectList',
    jsType: 'object[]',
    normalization: 'each item validated against the closed nested field schema',
    validation: 'bounded array of closed typed objects; unknown item fields rejected'
  })
});

const FIELD_NAME_PATTERN = /^[a-z][a-zA-Z0-9]{0,39}$/;
const RESERVED_FIELD_NAMES = Object.freeze(['constructor', 'prototype', '__proto__', 'toString', 'hasOwnProperty']);
const PREFIX_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const COMMON_OPTIONS = Object.freeze([
  'type',
  'required',
  'defaultValue',
  'description',
  'source',
  'errorPrefix'
]);

const TYPE_OPTIONS = Object.freeze({
  text: Object.freeze(['minChars', 'maxChars', 'allowEmpty']),
  textArray: Object.freeze(['minItems', 'maxItems', 'itemMinChars', 'itemMaxChars', 'itemCodePrefix']),
  email: Object.freeze(['maxChars', 'allowEmpty']),
  contactForm: Object.freeze([]),
  boolean: Object.freeze([]),
  enum: Object.freeze(['values']),
  objectList: Object.freeze(['fields', 'minItems', 'maxItems', 'itemCodePrefix'])
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function fieldError(code, message, path, field, context = {}, hint = null) {
  return makeError({
    code,
    message,
    path,
    field: field ?? null,
    page: context.page ?? null,
    moduleIndex: context.moduleIndex ?? null,
    moduleId: context.moduleId ?? null,
    hint
  });
}

function cloneAndFreeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(cloneAndFreeze));
  if (isPlainObject(value)) {
    const copy = {};
    for (const key of Object.keys(value)) copy[key] = cloneAndFreeze(value[key]);
    return Object.freeze(copy);
  }
  return value;
}

function snake(value) {
  return String(value).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function pluralSingular(name) {
  if (name.endsWith('ies') && name.length > 3) return name.slice(0, -3) + 'y';
  if (name.endsWith('s') && !name.endsWith('ss') && name.length > 2) return name.slice(0, -1);
  return name;
}

function invalidOption(type, key) {
  const error = new TypeError('Unknown option for ' + type + ' field: ' + describeValue(key));
  error.code = 'invalid_field_option';
  return error;
}

function integerOption(options, key, fallback, { min = 0, max = 100000 } = {}) {
  if (options[key] === undefined) return fallback;
  const value = options[key];
  if (!Number.isInteger(value) || value < min || value > max) {
    const error = new TypeError('Field option ' + key + ' must be an integer between ' + min + ' and ' + max);
    error.code = 'invalid_field_option';
    throw error;
  }
  return value;
}

function booleanOption(options, key, fallback) {
  if (options[key] === undefined) return fallback;
  if (typeof options[key] !== 'boolean') {
    const error = new TypeError('Field option ' + key + ' must be a boolean');
    error.code = 'invalid_field_option';
    throw error;
  }
  return options[key];
}

function stringOption(options, key) {
  if (options[key] === undefined) return undefined;
  if (typeof options[key] !== 'string' || options[key].length === 0 || options[key].length > 120) {
    const error = new TypeError('Field option ' + key + ' must be a bounded non-empty string');
    error.code = 'invalid_field_option';
    throw error;
  }
  return options[key];
}

function prefixOption(options, key) {
  const value = stringOption(options, key);
  if (value !== undefined && !PREFIX_PATTERN.test(value)) {
    const error = new TypeError('Field option ' + key + ' must match ' + PREFIX_PATTERN.source);
    error.code = 'invalid_field_option';
    throw error;
  }
  return value;
}

function validateDescription(description) {
  if (description === undefined) return undefined;
  if (typeof description !== 'string') {
    const error = new TypeError('Field description must be plain text');
    error.code = 'invalid_field_option';
    throw error;
  }
  const checked = validateSafeText(description, { path: 'description', allowEmpty: true, maxChars: 500 });
  if (!checked.ok) {
    const error = new TypeError('Field description is invalid: ' + checked.errors.map(item => item.code).join(', '));
    error.code = 'invalid_field_option';
    throw error;
  }
  return checked.value;
}

function normalizeFieldMap(fields, pathPrefix = 'fields') {
  if (!isPlainObject(fields)) {
    throw new TypeError(pathPrefix + ' must be an object of typed field definitions');
  }
  const entries = {};
  for (const name of Object.keys(fields)) {
    if (typeof name !== 'string' || !FIELD_NAME_PATTERN.test(name) || RESERVED_FIELD_NAMES.includes(name)) {
      const error = new TypeError('Invalid field name at ' + pathPrefix + ': ' + describeValue(name));
      error.code = 'invalid_field_name';
      throw error;
    }
    const raw = fields[name];
    if (!isPlainObject(raw)) {
      const error = new TypeError('Field definition for ' + name + ' must be an object');
      error.code = 'invalid_field_definition';
      throw error;
    }
    entries[name] = defineField(raw.type, { ...raw, _sourcePath: pathPrefix + '.' + name });
  }
  return Object.freeze(entries);
}

function defaultFieldValue(field) {
  if (!Object.hasOwn(field, 'defaultValue') || field.defaultValue === undefined) return undefined;
  return cloneAndFreeze(field.defaultValue);
}

function validateFieldValue(field, raw, { localPath, pathBase, context }) {
  const errors = [];
  const fullPath = localPath => (pathBase ? pathBase + '.' + localPath : localPath);
  const push = (code, local, message, hint = null) => {
    errors.push(fieldError(code, message, fullPath(local), local, context, hint));
  };
  const leaf = localPath.includes('.') ? localPath.slice(localPath.lastIndexOf('.') + 1) : localPath;
  const code = snake(leaf.replace(/\[.*$/, '')) || 'field';
  const name = localPath;

  if (raw === undefined) {
    if (field.required) {
      if (field.type === 'textArray') {
        push(code + '_required', localPath, name + ' requires at least one item');
      } else if (field.type === 'text') {
        push(code + '_required', localPath, name + ' is required');
      } else if (field.type === 'email') {
        push((field.errorPrefix ?? code) + '_required', localPath, name + ' is required');
      } else {
        push(code + '_required', localPath, name + ' is required');
      }
      return { errors, value: undefined, present: false };
    }
    return { errors, value: defaultFieldValue(field), present: false };
  }
  const present = true;

  if (field.type === 'text') {
    if (typeof raw !== 'string') {
      push(code + '_invalid_type', localPath, name + ' must be plain text');
      return { errors, value: undefined, present };
    }
    const checked = validateSafeText(raw, {
      path: localPath,
      allowEmpty: field.allowEmpty,
      minChars: field.minChars,
      maxChars: field.maxChars
    });
    for (const entry of checked.errors) {
      if (entry.code === 'text_required') {
        push(code + '_required', localPath, name + ' is required');
      } else if (entry.code === 'text_too_long') {
        push(code + '_too_long', localPath, name + ' is too long (max ' + field.maxChars + ' characters)');
      } else if (entry.code === 'text_too_short') {
        push(code + '_too_short', localPath, name + ' is too short (min ' + field.minChars + ' characters)');
      } else {
        push(entry.code, entry.path || localPath, name + ': ' + entry.message);
      }
    }
    return { errors, value: checked.value, present };
  }

  if (field.type === 'textArray') {
    if (!Array.isArray(raw)) {
      push(code + '_invalid_type', localPath, name + ' must be an array of plain-text items');
      return { errors, value: undefined, present };
    }
    if (field.required && raw.length === 0) {
      push(code + '_required', localPath, name + ' requires at least one item');
    } else if (raw.length < field.minItems) {
      push(code + '_too_few', localPath, name + ' requires at least ' + field.minItems + ' item(s)');
    }
    if (raw.length > field.maxItems) {
      push(code + '_too_many', localPath, name + ' has too many items (max ' + field.maxItems + ')');
    }
    const itemCode = field.itemCodePrefix ?? snake(pluralSingular(leaf.replace(/\[.*$/, '')));
    const values = [];
    raw.forEach((item, index) => {
      const itemLocal = localPath + '[' + index + ']';
      if (typeof item !== 'string') {
        push(itemCode + '_invalid_type', itemLocal, name + ' item must be plain text');
        return;
      }
      const checked = validateSafeText(item, {
        path: itemLocal,
        allowEmpty: false,
        minChars: field.itemMinChars,
        maxChars: field.itemMaxChars
      });
      for (const entry of checked.errors) {
        if (entry.code === 'text_required') {
          push(itemCode + '_empty', itemLocal, name + '[' + index + '] must not be blank');
        } else if (entry.code === 'text_too_long') {
          push(itemCode + '_too_long', itemLocal, 'item is too long (max ' + field.itemMaxChars + ' characters)');
        } else if (entry.code === 'text_too_short') {
          push(itemCode + '_too_short', itemLocal, 'item is too short (min ' + field.itemMinChars + ' characters)');
        } else {
          push(entry.code, entry.path || itemLocal, name + '[' + index + ']: ' + entry.message);
        }
      }
      values.push(checked.value);
    });
    return { errors, value: cloneAndFreeze(values), present };
  }

  if (field.type === 'email') {
    const prefix = field.errorPrefix ?? code;
    const checked = validateEmailAddress(raw, {
      path: localPath,
      maxChars: field.maxChars,
      allowEmpty: field.allowEmpty
    });
    for (const entry of checked.errors) {
      if (entry.code === 'invalid_email') push(prefix + '_invalid', localPath, name + ': ' + entry.message);
      else if (entry.code === 'email_too_long') push(prefix + '_too_long', localPath, name + ': ' + entry.message);
      else if (entry.code === 'email_required') push(prefix + '_required', localPath, name + ' is required');
      else push(entry.code, entry.path || localPath, name + ': ' + entry.message);
    }
    return { errors, value: checked.value, present };
  }

  if (field.type === 'contactForm') {
    const checked = validateContactFormAttachment(raw, { path: localPath });
    for (const entry of checked.errors) {
      const local = entry.path && entry.path.length > 0 ? entry.path : localPath;
      push(entry.code, local, entry.message);
    }
    return { errors, value: checked.value === undefined ? undefined : cloneAndFreeze(checked.value), present };
  }

  if (field.type === 'boolean') {
    if (typeof raw !== 'boolean') {
      push(code + '_invalid_type', localPath, name + ' must be a boolean');
      return { errors, value: undefined, present };
    }
    return { errors, value: raw, present };
  }

  if (field.type === 'enum') {
    if (typeof raw !== 'string' || !field.values.includes(raw)) {
      push(
        code + '_invalid_value',
        localPath,
        name + ' must be one of: ' + field.values.join(', ') + ' (received ' + describeValue(raw) + ')'
      );
      return { errors, value: undefined, present };
    }
    return { errors, value: raw, present };
  }

  if (field.type === 'objectList') {
    if (!Array.isArray(raw)) {
      push(code + '_invalid_type', localPath, name + ' must be an array of objects');
      return { errors, value: undefined, present };
    }
    if (field.required && raw.length === 0) {
      push(code + '_required', localPath, name + ' requires at least one item');
    } else if (raw.length < field.minItems) {
      push(code + '_too_few', localPath, name + ' requires at least ' + field.minItems + ' item(s)');
    }
    if (raw.length > field.maxItems) {
      push(code + '_too_many', localPath, name + ' has too many items (max ' + field.maxItems + ')');
    }
    const itemCode = field.itemCodePrefix ?? snake(pluralSingular(leaf.replace(/\[.*$/, '')));
    const values = [];
    raw.forEach((item, index) => {
      const itemLocal = localPath + '[' + index + ']';
      if (!isPlainObject(item)) {
        push(itemCode + '_invalid_type', itemLocal, name + '[' + index + '] must be an object');
        return;
      }
      for (const key of Object.keys(item)) {
        if (!Object.hasOwn(field.fields, key)) {
          const local = itemLocal + '.' + key;
          push('unknown_prop', local, 'Unknown/unsupported prop for ' + localPath + ': ' + safeLabel(key));
        }
      }
      const itemValues = {};
      for (const nestedName of Object.keys(field.fields)) {
        const nestedField = field.fields[nestedName];
        const nestedRaw = Object.hasOwn(item, nestedName) ? item[nestedName] : undefined;
        const nested = validateFieldValue(nestedField, nestedRaw, {
          localPath: itemLocal + '.' + nestedName,
          pathBase,
          context
        });
        errors.push(...nested.errors);
        if (nested.value !== undefined) itemValues[nestedName] = nested.value;
      }
      values.push(itemValues);
    });
    return { errors, value: cloneAndFreeze(values), present };
  }

  push('unsupported_field_type', localPath, 'Unsupported field type: ' + describeValue(field.type));
  return { errors, value: undefined, present };
}

export function defineField(type, options = {}) {
  if (!FIELD_TYPE_IDS.includes(type)) {
    const error = new TypeError('Unsupported field type: ' + describeValue(type));
    error.code = 'invalid_field_type';
    throw error;
  }
  if (!isPlainObject(options)) {
    const error = new TypeError('Field options must be an object');
    error.code = 'invalid_field_option';
    throw error;
  }
  const allowed = [...COMMON_OPTIONS, ...TYPE_OPTIONS[type]];
  for (const key of Object.keys(options)) {
    if (key === '_sourcePath') continue;
    if (!allowed.includes(key)) throw invalidOption(type, key);
  }
  const required = booleanOption(options, 'required', false);
  const description = validateDescription(options.description);
  const source = stringOption(options, 'source');
  const errorPrefix = prefixOption(options, 'errorPrefix');
  const base = { type, required };
  if (options.defaultValue !== undefined) base.defaultValue = cloneAndFreeze(options.defaultValue);
  if (description !== undefined) base.description = description;
  if (source !== undefined) base.source = source;
  if (errorPrefix !== undefined) base.errorPrefix = errorPrefix;

  if (type === 'text') {
    const minChars = integerOption(options, 'minChars', 0, { min: 0, max: 100000 });
    const maxChars = integerOption(options, 'maxChars', 1000, { min: 1, max: 100000 });
    if (minChars > maxChars) {
      const error = new TypeError('text field minChars must not exceed maxChars');
      error.code = 'invalid_field_option';
      throw error;
    }
    const allowEmpty = booleanOption(options, 'allowEmpty', !required);
    if (required && allowEmpty) {
      const error = new TypeError('required text fields cannot allow empty values');
      error.code = 'invalid_field_option';
      throw error;
    }
    return Object.freeze({ ...base, minChars, maxChars, allowEmpty });
  }

  if (type === 'textArray') {
    const minItems = integerOption(options, 'minItems', 0, { min: 0, max: 100 });
    const maxItems = integerOption(options, 'maxItems', 12, { min: 1, max: 200 });
    if (minItems > maxItems) {
      const error = new TypeError('textArray field minItems must not exceed maxItems');
      error.code = 'invalid_field_option';
      throw error;
    }
    const itemMinChars = integerOption(options, 'itemMinChars', 1, { min: 0, max: 10000 });
    const itemMaxChars = integerOption(options, 'itemMaxChars', 120, { min: 1, max: 10000 });
    if (itemMinChars > itemMaxChars) {
      const error = new TypeError('textArray field itemMinChars must not exceed itemMaxChars');
      error.code = 'invalid_field_option';
      throw error;
    }
    const itemCodePrefix = prefixOption(options, 'itemCodePrefix');
    return Object.freeze({
      ...base,
      minItems,
      maxItems,
      itemMinChars,
      itemMaxChars,
      ...(itemCodePrefix !== undefined ? { itemCodePrefix } : {})
    });
  }

  if (type === 'email') {
    const maxChars = integerOption(options, 'maxChars', 254, { min: 5, max: 254 });
    const allowEmpty = booleanOption(options, 'allowEmpty', !required);
    if (required && allowEmpty) {
      const error = new TypeError('required email fields cannot allow empty values');
      error.code = 'invalid_field_option';
      throw error;
    }
    return Object.freeze({ ...base, maxChars, allowEmpty });
  }

  if (type === 'contactForm') {
    return Object.freeze({ ...base });
  }

  if (type === 'boolean') {
    return Object.freeze({ ...base });
  }

  if (type === 'enum') {
    if (!Array.isArray(options.values) || options.values.length === 0) {
      const error = new TypeError('enum field requires a non-empty values array');
      error.code = 'invalid_field_option';
      throw error;
    }
    const values = [];
    for (const value of options.values) {
      if (typeof value !== 'string' || value.length === 0 || value.length > 80) {
        const error = new TypeError('enum values must be bounded non-empty strings');
        error.code = 'invalid_field_option';
        throw error;
      }
      if (values.includes(value)) {
        const error = new TypeError('enum values must be unique');
        error.code = 'invalid_field_option';
        throw error;
      }
      values.push(value);
    }
    return Object.freeze({ ...base, values: Object.freeze(values) });
  }

  // objectList
  const minItems = integerOption(options, 'minItems', 0, { min: 0, max: 100 });
  const maxItems = integerOption(options, 'maxItems', 12, { min: 1, max: 200 });
  if (minItems > maxItems) {
    const error = new TypeError('objectList field minItems must not exceed maxItems');
    error.code = 'invalid_field_option';
    throw error;
  }
  if (!isPlainObject(options.fields)) {
    const error = new TypeError('objectList field requires a nested fields schema');
    error.code = 'invalid_field_option';
    throw error;
  }
  const nestedFields = normalizeFieldMap(options.fields, 'fields');
  const itemCodePrefix = prefixOption(options, 'itemCodePrefix');
  return Object.freeze({
    ...base,
    minItems,
    maxItems,
    fields: nestedFields,
    ...(itemCodePrefix !== undefined ? { itemCodePrefix } : {})
  });
}

export const textField = options => defineField('text', options);
export const textArrayField = options => defineField('textArray', options);
export const emailField = options => defineField('email', options);
export const contactFormField = options => defineField('contactForm', options);
export const booleanField = options => defineField('boolean', options);
export const enumField = options => defineField('enum', options);
export const objectListField = options => defineField('objectList', options);

export function compileFieldSchema(spec = {}, maybeOptions = {}) {
  let id = null;
  let version = TYPED_SCHEMA_VERSION;
  let fields;
  let description = '';
  if (isPlainObject(spec) && Object.hasOwn(spec, 'fields')) {
    id = spec.id ?? null;
    version = spec.version ?? TYPED_SCHEMA_VERSION;
    fields = spec.fields;
    description = spec.description ?? '';
    for (const key of Object.keys(spec)) {
      if (!['id', 'version', 'fields', 'description'].includes(key)) {
        const error = new TypeError('Unknown typed schema field: ' + describeValue(key));
        error.code = 'invalid_schema_field';
        throw error;
      }
    }
  } else {
    fields = spec;
    id = maybeOptions.id ?? null;
    version = maybeOptions.version ?? TYPED_SCHEMA_VERSION;
    description = maybeOptions.description ?? '';
    for (const key of Object.keys(maybeOptions)) {
      if (!['id', 'version', 'description'].includes(key)) {
        const error = new TypeError('Unknown typed schema option: ' + describeValue(key));
        error.code = 'invalid_schema_option';
        throw error;
      }
    }
  }
  if (id !== null && (typeof id !== 'string' || id.length === 0 || id.length > 120)) {
    const error = new TypeError('Typed schema id must be a bounded string');
    error.code = 'invalid_schema_id';
    throw error;
  }
  if (!Number.isInteger(version) || version < 1) {
    const error = new TypeError('Typed schema version must be a positive integer');
    error.code = 'schema_version_unsupported';
    throw error;
  }
  if (version !== TYPED_SCHEMA_VERSION) {
    const error = new TypeError('Unsupported typed schema version: ' + describeValue(version));
    error.code = 'schema_version_unsupported';
    throw error;
  }
  const normalizedFields = normalizeFieldMap(fields, 'fields');
  const fieldNames = Object.freeze(Object.keys(normalizedFields));
  const compiled = {
    schema: TYPED_SCHEMA_SCHEMA,
    version,
    id,
    description: typeof description === 'string' ? description : '',
    fields: normalizedFields,
    fieldNames,
    policy: 'Closed typed schema: unknown fields are rejected; values are normalized and bounded.'
  };
  // Validate declared defaults against the field definitions before exposing.
  for (const name of fieldNames) {
    const field = normalizedFields[name];
    if (!Object.hasOwn(field, 'defaultValue') || field.defaultValue === undefined) continue;
    const result = validateFieldValue(field, field.defaultValue, {
      localPath: name,
      pathBase: 'default',
      context: {}
    });
    if (result.errors.length > 0) {
      const error = new TypeError(
        'Invalid defaultValue for field ' + name + ': ' + result.errors.map(entry => entry.code).join(', ')
      );
      error.code = 'invalid_field_default';
      error.errors = Object.freeze(result.errors);
      throw error;
    }
  }
  return Object.freeze(compiled);
}

export const defineFieldSchema = compileFieldSchema;

export function validateSchemaValue(schema, input, { path = 'props', context = {} } = {}) {
  const basePath = typeof path === 'string' && path.length > 0 ? path : 'props';
  const ctx = isPlainObject(context) ? context : {};
  if (!schema || schema.schema !== TYPED_SCHEMA_SCHEMA || !isPlainObject(schema.fields)) {
    return Object.freeze({
      ok: false,
      schemaVersion: null,
      values: Object.freeze({}),
      errors: Object.freeze([
        makeError({
          code: 'invalid_schema',
          message: 'Typed schema is missing or invalid.',
          path: basePath,
          field: null,
          page: ctx.page ?? null,
          moduleIndex: ctx.moduleIndex ?? null,
          moduleId: ctx.moduleId ?? null
        })
      ])
    });
  }
  if (!isPlainObject(input)) {
    return Object.freeze({
      ok: false,
      schemaVersion: schema.version,
      values: Object.freeze({}),
      errors: Object.freeze([
        makeError({
          code: 'value_invalid',
          message: 'Value must be a closed object matching the typed schema.',
          path: basePath,
          field: null,
          page: ctx.page ?? null,
          moduleIndex: ctx.moduleIndex ?? null,
          moduleId: ctx.moduleId ?? null
        })
      ])
    });
  }
  const errors = [];
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(schema.fields, key)) {
      errors.push(makeError({
        code: 'unknown_prop',
        message: 'Unknown/unsupported prop: ' + safeLabel(key),
        path: basePath + '.' + key,
        field: key,
        page: ctx.page ?? null,
        moduleIndex: ctx.moduleIndex ?? null,
        moduleId: ctx.moduleId ?? null
      }));
    }
  }
  const values = {};
  for (const name of schema.fieldNames) {
    const field = schema.fields[name];
    const raw = Object.hasOwn(input, name) ? input[name] : undefined;
    const result = validateFieldValue(field, raw, {
      localPath: name,
      pathBase: basePath,
      context: ctx
    });
    errors.push(...result.errors);
    if (result.value !== undefined) values[name] = result.value;
  }
  // Scan every supplied prop (including unknown keys and nested values) for
  // secret-like content; never echo the matched value.
  for (const finding of validateNoSecrets(input, { path: basePath }).errors) {
    if (errors.some(entry => entry.code === 'secret_detected' && entry.path === finding.path)) continue;
    const relative = finding.path === basePath
      ? null
      : finding.path.startsWith(basePath + '.') ? finding.path.slice(basePath.length + 1) : finding.path;
    errors.push(makeError({
      code: finding.code,
      message: finding.message,
      path: finding.path,
      field: relative ?? 'props',
      page: ctx.page ?? null,
      moduleIndex: ctx.moduleIndex ?? null,
      moduleId: ctx.moduleId ?? null
    }));
  }
  return Object.freeze({
    ok: errors.length === 0,
    schemaVersion: schema.version,
    values: redactSecrets(values),
    errors: Object.freeze(errors)
  });
}

export function describeTypedSchema(schema) {
  if (!schema || schema.schema !== TYPED_SCHEMA_SCHEMA) {
    throw new TypeError('describeTypedSchema expects a compiled typed schema');
  }
  return Object.freeze({
    schema: schema.schema,
    version: schema.version,
    id: schema.id,
    fieldNames: schema.fieldNames,
    fields: Object.freeze(Object.fromEntries(schema.fieldNames.map(name => [
      name,
      Object.freeze({
        type: schema.fields[name].type,
        required: schema.fields[name].required === true,
        ...(schema.fields[name].type === 'enum' ? { values: schema.fields[name].values } : {}),
        ...(schema.fields[name].type === 'objectList'
          ? { itemFields: Object.freeze(Object.keys(schema.fields[name].fields)) }
          : {})
      })
    ])))
  });
}
