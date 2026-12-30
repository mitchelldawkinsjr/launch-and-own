// WS15 validation layer (M3 hub #313, work thread #359).
//
// Wraps the WS5 validator with the explicit WS15 registry extension. WS5 checks
// the frozen v2 spec shape, shell placement, family/order rules, routes,
// instance uniqueness, links and assets. WS15 then validates the closed
// module-level props for the four WS15 variants against their registered typed
// schemas, validates any declared contactForm adapter through the frozen WS3
// contract, and merges normalized props back into the result. Pure ESM.

import {
  COLOR_MODES,
  DENSITY_MODES,
  PRESET_IDS,
  deriveInstanceId,
  isValidScopeKey,
  isValidSlot,
  validateInstanceId
} from '../../../../src/ws2-define/index.mjs';
import {
  validateContactFormAttachment,
  validateNoSecrets
} from '../../../../src/ws3-define/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  makeError,
  safeLabel,
  validateSiteSpec
} from '../ws5-implement/index.mjs';
import {
  WS15_MODULE_IDS,
  WS15_MODULE_FIXTURES_SCHEMA,
  WS15_MODULE_FIXTURES_VERSION,
  WS15_SCHEMA,
  WS15_VERSION
} from './contract.mjs';
import {
  WS5_COMPAT_REGISTRY,
  WS15_FIELD_SCHEMAS,
  WS15_REGISTRY_ID,
  getWs15Descriptor,
  isWs15ModuleId,
  validateWs15ModuleProps
} from './descriptors.mjs';

export const WS15_VALIDATION_SCHEMA = 'launch-and-own/ws15-validation';
export const WS15_VALIDATION_VERSION = 1;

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

function stripModuleProps(input, basePath, preErrors) {
  if (!isPlainObject(input) || !Array.isArray(input.modules)) return input;
  const modules = input.modules.map((entry, index) => {
    if (!isPlainObject(entry)) return entry;
    const { props, ...rest } = entry;
    if (props === undefined) return rest;
    const moduleId = typeof entry.id === 'string' ? entry.id : null;
    const builtinDescriptor = typeof moduleId === 'string' ? DEFAULT_MODULE_REGISTRY.get(moduleId) : null;
    const ws15Descriptor = isWs15ModuleId(moduleId) ? getWs15Descriptor(moduleId) : null;
    const fallbackPage = builtinDescriptor?.defaultPage ?? ws15Descriptor?.defaultPage ?? null;
    const page = typeof entry.page === 'string' ? entry.page : fallbackPage;
    const path = basePath + '.modules[' + index + '].props';
    if (isWs15ModuleId(moduleId)) {
      if (!isPlainObject(props)) {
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
      }
    } else if (typeof moduleId === 'string' && DEFAULT_MODULE_REGISTRY.has(moduleId)) {
      preErrors.push(makeError({
        code: 'props_not_allowed_for_builtin',
        message: 'Module-level props are not accepted for built-in variant ' + safeLabel(moduleId),
        path,
        field: 'props',
        page,
        moduleIndex: index,
        moduleId,
        hint: 'Built-in variants derive their props from the closed v2 spec fields only.'
      }));
    }
    return rest;
  });
  return { ...input, modules };
}

function contactFormCheck(raw, path = 'contactForm') {
  const checked = validateContactFormAttachment(raw, { path });
  return Object.freeze({
    ok: checked.ok,
    provided: raw !== undefined,
    value: checked.ok ? checked.value : null,
    errors: checked.errors
  });
}

export function validateWs15Spec(input, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const basePath = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : 'spec';
  const preErrors = [];
  const contactForm = opts.contactForm !== undefined
    ? contactFormCheck(opts.contactForm)
    : Object.freeze({ ok: true, provided: false, value: null, errors: Object.freeze([]) });
  if (opts.contactForm !== undefined && !contactForm.ok) {
    for (const entry of contactForm.errors) preErrors.push(entry);
  }
  const baseInput = stripModuleProps(input, basePath, preErrors);

  const baseOptions = { registry: WS5_COMPAT_REGISTRY };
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
      if (!isPlainObject(entry) || !isWs15ModuleId(entry.id)) return;
      if (entry.props !== undefined && !isPlainObject(entry.props)) return;
      const descriptor = getWs15Descriptor(entry.id);
      const rawProps = entry.props === undefined ? {} : entry.props;
      const page = typeof entry.page === 'string' ? entry.page : descriptor.defaultPage;
      const checked = validateWs15ModuleProps(entry.id, rawProps, {
        path: basePath + '.modules[' + index + '].props',
        context: { page, moduleIndex: index, moduleId: entry.id }
      });
      modulePropValues.set(index, checked.values);
      for (const error of checked.errors) propErrors.push(error);
    });
  }

  const extraErrors = [];
  if (Array.isArray(base.pages)) {
    for (const page of base.pages) {
      if (!Array.isArray(page.modules)) continue;
      const forms = page.modules.filter(module =>
        module.id === 'contact.form' ||
        (module.id === 'contact.split-form' && opts.contactForm !== undefined)
      );
      if (forms.length > 1) {
        extraErrors.push(makeError({
          code: 'multiple_contact_forms',
          message: 'Page ' + safeLabel(page.page) + ' would render more than one contact form',
          path: basePath + '.pages.' + page.page,
          field: 'contactForm',
          page: page.page,
          moduleIndex: forms[1].index ?? null,
          moduleId: forms[1].id ?? null,
          hint: 'Keep one form-producing contact module per page.'
        }));
      }
    }
  }

  const errors = dedupeErrors([...base.errors, ...preErrors, ...propErrors, ...extraErrors]);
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
    contactForm: contactForm.ok ? contactForm.value : null,
    ws15: Object.freeze({
      schema: WS15_VALIDATION_SCHEMA,
      version: WS15_VALIDATION_VERSION,
      registryId: WS15_REGISTRY_ID,
      supportedModuleIds: WS15_MODULE_IDS,
      validatedPropModules: Object.freeze([...modulePropValues.keys()]),
      contactFormProvided: contactForm.provided,
      contactFormValid: contactForm.ok
    })
  });
}

export function validateDesignSpec(input, options = {}) {
  return validateWs15Spec(input, options);
}

function fixtureCaseErrors(doc, push) {
  const errors = [];
  const add = (code, path, message, extra = {}) => {
    const entry = makeError({
      code,
      path,
      message,
      field: extra.field ?? null,
      page: extra.page ?? null,
      moduleIndex: extra.moduleIndex ?? null,
      moduleId: extra.moduleId ?? null,
      hint: extra.hint ?? null
    });
    errors.push(entry);
    if (push) push(entry);
  };
  if (!isPlainObject(doc)) {
    add('invalid_module_fixtures', '$', 'WS15 module fixtures must be an object');
    return errors;
  }
  for (const key of Object.keys(doc)) {
    if (!['schema', 'version', 'cases'].includes(key)) {
      add('unknown_module_fixture_field', key, 'Unknown module fixture field: ' + safeLabel(key));
    }
  }
  if (doc.schema !== WS15_MODULE_FIXTURES_SCHEMA) {
    add('invalid_module_fixture_schema', 'schema', 'Module fixtures require schema ' + WS15_MODULE_FIXTURES_SCHEMA);
  }
  if (doc.version !== WS15_MODULE_FIXTURES_VERSION) {
    add('module_fixture_version_unsupported', 'version', 'Module fixtures require version ' + WS15_MODULE_FIXTURES_VERSION);
  }
  if (!Array.isArray(doc.cases) || doc.cases.length === 0) {
    add('module_fixture_cases_required', 'cases', 'Module fixtures require a non-empty cases array');
    return errors;
  }
  const seenIds = new Set();
  doc.cases.forEach((entry, index) => {
    const path = 'cases[' + index + ']';
    if (!isPlainObject(entry)) {
      add('invalid_module_fixture_case', path, 'Module fixture case must be an object');
      return;
    }
    const allowed = ['id', 'moduleId', 'preset', 'colorMode', 'density', 'scopeKey', 'slot', 'instanceId', 'props', 'note'];
    for (const key of Object.keys(entry)) {
      if (!allowed.includes(key)) {
        add('unknown_module_fixture_case_field', path + '.' + key, 'Unknown module fixture case field: ' + safeLabel(key));
      }
    }
    if (typeof entry.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(entry.id)) {
      add('invalid_fixture_id', path + '.id', 'Fixture case id must be lowercase letters, digits and hyphens');
    } else if (seenIds.has(entry.id)) {
      add('duplicate_fixture_id', path + '.id', 'Duplicate fixture case id: ' + entry.id);
    } else {
      seenIds.add(entry.id);
    }
    if (!isWs15ModuleId(entry.moduleId)) {
      add('unknown_ws15_module_id', path + '.moduleId', 'Fixture case must target one of: ' + WS15_MODULE_IDS.join(', '), {
        moduleId: typeof entry.moduleId === 'string' ? entry.moduleId : null
      });
      return;
    }
    if (!PRESET_IDS.includes(entry.preset)) {
      add('invalid_fixture_preset', path + '.preset', 'Fixture preset must be one of: ' + PRESET_IDS.join(', '), { moduleId: entry.moduleId });
    }
    if (!COLOR_MODES.includes(entry.colorMode)) {
      add('invalid_fixture_color_mode', path + '.colorMode', 'Fixture colorMode must be one of: ' + COLOR_MODES.join(', '), { moduleId: entry.moduleId });
    }
    if (!DENSITY_MODES.includes(entry.density)) {
      add('invalid_fixture_density', path + '.density', 'Fixture density must be one of: ' + DENSITY_MODES.join(', '), { moduleId: entry.moduleId });
    }
    if (!isValidScopeKey(entry.scopeKey)) {
      add('invalid_fixture_scope_key', path + '.scopeKey', 'Fixture scopeKey must be an opaque runtime scope key', { moduleId: entry.moduleId });
    }
    if (!isValidSlot(entry.slot)) {
      add('invalid_fixture_slot', path + '.slot', 'Fixture slot must be root, header, footer or <page>:<NN>', { moduleId: entry.moduleId });
    }
    if (isValidScopeKey(entry.scopeKey) && isValidSlot(entry.slot)) {
      const derived = deriveInstanceId({ scopeKey: entry.scopeKey, slot: entry.slot, moduleId: entry.moduleId });
      if (entry.instanceId !== undefined) {
        if (!validateInstanceId(entry.instanceId) || entry.instanceId !== derived) {
          add('fixture_instance_id_mismatch', path + '.instanceId', 'Fixture instanceId must equal the derived WS2 instance ID', {
            moduleId: entry.moduleId,
            field: 'instanceId'
          });
        }
      }
    }
    if (entry.props === undefined) {
      add('fixture_props_required', path + '.props', 'Fixture case requires explicit props', {
        moduleId: entry.moduleId,
        field: 'props'
      });
      return;
    }
    if (!isPlainObject(entry.props)) {
      add('fixture_props_invalid_type', path + '.props', 'Fixture props must be a closed object', {
        moduleId: entry.moduleId,
        field: 'props'
      });
      return;
    }
    const checked = validateWs15ModuleProps(entry.moduleId, entry.props, {
      path: path + '.props',
      context: { moduleIndex: index, moduleId: entry.moduleId, page: 'index' }
    });
    for (const error of checked.errors) errors.push(error);
    if (entry.note !== undefined) {
      if (typeof entry.note !== 'string' || entry.note.length > 200) {
        add('invalid_fixture_note', path + '.note', 'Fixture note must be plain text up to 200 characters', {
          moduleId: entry.moduleId
        });
      } else {
        const secrets = validateNoSecrets(entry.note, { path: path + '.note' }).errors;
        for (const finding of secrets) errors.push(finding);
      }
    }
  });
  return errors;
}

export function validateWs15ModuleFixtures(doc) {
  const errors = fixtureCaseErrors(doc);
  const frozen = dedupeErrors(errors);
  return Object.freeze({
    ok: frozen.length === 0,
    schema: WS15_MODULE_FIXTURES_SCHEMA,
    version: WS15_MODULE_FIXTURES_VERSION,
    errors: frozen
  });
}

export function fixtureCaseCounts(doc) {
  if (!isPlainObject(doc) || !Array.isArray(doc.cases)) return Object.freeze({});
  const counts = {};
  for (const entry of doc.cases) {
    if (isPlainObject(entry) && typeof entry.moduleId === 'string') {
      counts[entry.moduleId] = (counts[entry.moduleId] ?? 0) + 1;
    }
  }
  return Object.freeze(counts);
}

export const WS15_VALIDATOR_CONTRACT = Object.freeze({
  schema: WS15_SCHEMA,
  version: WS15_VERSION,
  validator: Object.freeze({
    schema: WS15_VALIDATION_SCHEMA,
    version: WS15_VALIDATION_VERSION,
    uses: Object.freeze(['ws5-validator@1', 'ws5-typed-schema@1', 'ws3-contact-form-contract@1', 'ws15-registry-extension@1'])
  }),
  fixtureSchema: WS15_MODULE_FIXTURES_SCHEMA,
  fixtureVersion: WS15_MODULE_FIXTURES_VERSION,
  schemaFields: Object.freeze(Object.keys(WS15_FIELD_SCHEMAS))
});
