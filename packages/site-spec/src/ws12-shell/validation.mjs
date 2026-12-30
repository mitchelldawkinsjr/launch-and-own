// WS12 validation layer (M3 hub #313, work thread #356).
//
// Wraps the WS5 validator with the explicit WS12 registry. WS5 checks the
// frozen v2 spec shape, shell placement, family/order rules, routes, instance
// uniqueness, links and assets through WS5-compatible shadow descriptors.
// WS12 then validates the closed module-level props for all five variants
// against their registered typed schemas and merges the normalized props back
// into the validation result. Pure ESM.

import {
  validateNoSecrets
} from '../../../../src/ws3-define/index.mjs';
import {
  makeError,
  safeLabel,
  validateSiteSpec
} from '../ws5-implement/index.mjs';
import {
  WS12_VARIANT_IDS,
  WS12_VARIANT_SET,
  WS12_VARIANTS,
  WS12_VALIDATION_SCHEMA,
  WS12_VALIDATION_VERSION
} from './contract.mjs';
import {
  WS12_COMPAT_REGISTRY,
  WS12_REGISTRY_ID,
  getWs12Descriptor,
  isWs12ModuleId,
  validateWs12ModuleProps
} from './descriptors.mjs';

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

function stripModuleProps(input, basePath, preErrors, capturedProps) {
  if (!isPlainObject(input) || !Array.isArray(input.modules)) return input;
  const modules = input.modules.map((entry, index) => {
    if (!isPlainObject(entry)) return entry;
    const { props, ...rest } = entry;
    if (props === undefined) return rest;
    const moduleId = typeof entry.id === 'string' ? entry.id : null;
    const descriptor = isWs12ModuleId(moduleId) ? getWs12Descriptor(moduleId) : null;
    const fallbackPage = descriptor?.defaultPage ?? null;
    const page = typeof entry.page === 'string' ? entry.page : fallbackPage;
    const path = basePath + '.modules[' + index + '].props';
    if (isWs12ModuleId(moduleId)) {
      if (WS12_VARIANTS[moduleId].propsMode === 'spec-bound') {
        preErrors.push(makeError({
          code: 'props_not_allowed_for_spec_bound',
          message: 'Module-level props are not accepted for spec-bound variant ' + safeLabel(moduleId),
          path,
          field: 'props',
          page,
          moduleIndex: index,
          moduleId,
          hint: 'Spec-bound variants derive their props from the closed v2 spec fields only.'
        }));
      } else if (!isPlainObject(props)) {
        preErrors.push(makeError({
          code: 'props_invalid_type',
          message: 'Module props for ' + safeLabel(moduleId) + ' must be a closed object',
          path,
          field: 'props',
          page,
          moduleIndex: index,
          moduleId,
          hint: 'Provide props as an object matching the registered typed schema.'
        }));
      } else {
        capturedProps.set(index, props);
      }
    }
    return rest;
  });
  return { ...input, modules };
}

function specBoundRawProps(descriptor, normalized) {
  const raw = {};
  for (const fieldName of descriptor.propSchema.fieldNames) {
    const fieldDefinition = descriptor.propSchema.fields[fieldName];
    const source = typeof fieldDefinition.source === 'string' && fieldDefinition.source.startsWith('spec.')
      ? fieldDefinition.source.slice('spec.'.length)
      : fieldName;
    const value = normalized && Object.hasOwn(normalized, source) ? normalized[source] : undefined;
    if (value !== undefined) raw[fieldName] = value;
  }
  return raw;
}

export function validateWs12Spec(input, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const basePath = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : 'spec';
  const preErrors = [];
  const capturedProps = new Map();
  const baseInput = stripModuleProps(input, basePath, preErrors, capturedProps);

  const baseOptions = { registry: WS12_COMPAT_REGISTRY };
  if (opts.path !== undefined) baseOptions.path = opts.path;
  if (opts.scopeKey !== undefined) baseOptions.scopeKey = opts.scopeKey;
  if (opts.contactForm !== undefined) baseOptions.contactForm = opts.contactForm;
  if (opts.links !== undefined) baseOptions.links = opts.links;

  const base = validateSiteSpec(baseInput, baseOptions);
  if (base.specVersion !== 2 || base.mode !== 'typed-validated') {
    if (preErrors.length === 0) return base;
    return Object.freeze({
      ...base,
      ok: false,
      errors: dedupeErrors([...base.errors, ...preErrors])
    });
  }

  const propErrors = [];
  const modulePropValues = new Map();
  if (isPlainObject(input) && Array.isArray(input.modules)) {
    input.modules.forEach((entry, index) => {
      if (!isPlainObject(entry) || !isWs12ModuleId(entry.id)) return;
      const descriptor = getWs12Descriptor(entry.id);
      const page = typeof entry.page === 'string' ? entry.page : descriptor.defaultPage;
      if (WS12_VARIANTS[entry.id].propsMode === 'module-props') {
        if (entry.props !== undefined && !isPlainObject(entry.props)) return;
        const rawProps = entry.props === undefined ? {} : entry.props;
        const checked = validateWs12ModuleProps(entry.id, rawProps, {
          path: basePath + '.modules[' + index + '].props',
          context: { page, moduleIndex: index, moduleId: entry.id }
        });
        modulePropValues.set(index, checked.values);
        for (const error of checked.errors) propErrors.push(error);
        for (const finding of validateNoSecrets(rawProps, { path: 'props' }).errors) {
          const relative = finding.path === 'props'
            ? null
            : finding.path.startsWith('props.') ? finding.path.slice(6) : finding.path;
          propErrors.push(makeError({
            code: finding.code,
            message: finding.message,
            path: basePath + '.modules[' + index + '].props' + (relative ? '.' + relative : ''),
            field: relative ?? 'props',
            page,
            moduleIndex: index,
            moduleId: entry.id
          }));
        }
      } else if (entry.props === undefined && base.ok) {
        const checked = validateWs12ModuleProps(entry.id, specBoundRawProps(descriptor, base.normalized), {
          path: basePath + '.modules[' + index + '].props',
          context: { page, moduleIndex: index, moduleId: entry.id }
        });
        modulePropValues.set(index, checked.values);
        for (const error of checked.errors) propErrors.push(error);
      }
    });
  }

  const errors = dedupeErrors([...base.errors, ...preErrors, ...propErrors]);
  const modules = base.modules.map(entry => {
    if (!modulePropValues.has(entry.index)) return entry;
    return Object.freeze({ ...entry, props: modulePropValues.get(entry.index) });
  });
  const pages = base.pages.map(page => Object.freeze({
    ...page,
    modules: Object.freeze(page.modules.map(module => {
      if (!modulePropValues.has(module.index)) return module;
      return Object.freeze({ ...module, props: modulePropValues.get(module.index) });
    }))
  }));
  const normalized = base.normalized
    ? Object.freeze({
      ...base.normalized,
      modules: Object.freeze(base.normalized.modules.map((module, position) => {
        const source = base.modules[position];
        if (!source || !modulePropValues.has(source.index)) return module;
        return Object.freeze({ ...module, props: modulePropValues.get(source.index) });
      }))
    })
    : null;

  return Object.freeze({
    ...base,
    ok: errors.length === 0,
    errors,
    modules: Object.freeze(modules),
    pages: Object.freeze(pages),
    normalized,
    ws12: Object.freeze({
      schema: WS12_VALIDATION_SCHEMA,
      version: WS12_VALIDATION_VERSION,
      registryId: WS12_REGISTRY_ID,
      supportedModuleIds: WS12_VARIANT_IDS,
      validatedPropModules: Object.freeze([...modulePropValues.keys()])
    })
  });
}

export function validateDesignSpec(input, options = {}) {
  return validateWs12Spec(input, options);
}

export function isWs12Variant(moduleId) {
  return typeof moduleId === 'string' && WS12_VARIANT_SET.has(moduleId);
}
