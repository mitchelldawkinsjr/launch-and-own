// WS5 typed module registry (M2 hub #313, work thread #331).
//
// A registry is an explicit, immutable set of reviewed module descriptors.
// Only registered module ids can be validated or resolved; duplicate,
// incompatible, prototype-shadowing or malformed descriptors are refused.
// The default registry contains the 14 frozen WS2/WS3 module variants, and
// additional reviewed descriptors can be registered via create/extend helpers.
// Pure ESM, zero dependencies beyond frozen WS2/WS3 contracts.

import {
  PRESETS,
  PRESET_IDS,
  PAGE_IDS,
  MODULE_VARIANTS,
  MODULE_ID_PATTERN,
  MODULE_FAMILY_PATTERN,
  sha256Hex,
  canonicalJson
} from '../../../../src/ws2-define/index.mjs';
import {
  MODULE_PROP_SCHEMAS,
  MODULE_MANIFEST_VERSION,
  validateSafeText
} from '../../../../src/ws3-define/index.mjs';
import {
  TYPED_SCHEMA_SCHEMA,
  compileFieldSchema,
  describeTypedSchema
} from './schema.mjs';
import {
  CONTRACT_VERSION,
  SCHEMA_VERSION,
  REGISTRY_VERSION,
  MODULE_VERSION,
  SUPPORTED_CONTRACT_VERSIONS,
  checkVersionCompatibility
} from './version.mjs';
import { makeError, describeValue, safeLabel } from './errors.mjs';

export const MODULE_REGISTRY_SCHEMA = 'launch-and-own/module-registry';
export const MODULE_REGISTRY_VERSION = REGISTRY_VERSION;
export const MODULE_DESCRIPTOR_SCHEMA = 'launch-and-own/module-descriptor';
export const MODULE_DESCRIPTOR_VERSION = 1;
export const DEFAULT_REGISTRY_ID = 'launch-and-own/default-registry';

export const MODULE_KINDS = Object.freeze(['shell', 'content']);
export const SHELL_SLOTS = Object.freeze(['header', 'footer']);
export const MODULE_ORDER_VALUES = Object.freeze([
  'first',
  'last',
  'first-content',
  'last-content',
  'after-hero-before-contact'
]);
export const SPEC_CONTENT_FIELDS = Object.freeze([
  'name',
  'tagline',
  'about',
  'services',
  'contactEmail'
]);
export const MODULE_REQUIRES_KEYS = Object.freeze(['contentFields', 'attachment', 'assets']);

const REGISTRY_BRAND = Symbol('launch-and-own.ws5.registry');
const DESCRIPTOR_VERSION_FIELD = 'descriptorVersion';
const BINDING_PATTERN = /^[a-z][a-zA-Z0-9]{0,39}$/;

const DESCRIPTOR_KEYS = Object.freeze([
  'schema',
  'descriptorVersion',
  'id',
  'family',
  'variant',
  'kind',
  'label',
  'description',
  'version',
  'contractVersion',
  'schemaVersion',
  'propSchema',
  'fields',
  'bindings',
  'presetSupport',
  'defaultPage',
  'order',
  'shellSlot',
  'requires'
]);

export class ModuleRegistrationError extends Error {
  constructor(code, message, errors = []) {
    super(message);
    this.name = 'ModuleRegistrationError';
    this.code = code;
    this.errors = Object.freeze([...errors]);
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function registrationError(code, path, message, hint = null, moduleId = null) {
  return makeError({
    code,
    message,
    path,
    field: path.length > 0 ? path : null,
    page: null,
    moduleIndex: null,
    moduleId,
    hint
  });
}

function normalizeDescriptor(input, path = 'module') {
  const errors = [];
  const push = (code, fieldPath, message, hint = null, moduleId = null) => {
    errors.push(registrationError(
      code,
      fieldPath ? path + '.' + fieldPath : path,
      message,
      hint,
      moduleId
    ));
  };
  if (!isPlainObject(input)) {
    push('invalid_module_descriptor', '', 'Module descriptor must be an object');
    return { descriptor: null, errors };
  }
  for (const key of Object.keys(input)) {
    if (!DESCRIPTOR_KEYS.includes(key)) {
      push('unknown_module_descriptor_field', key, 'Unknown module descriptor field: ' + safeLabel(key));
    }
  }
  const id = input.id;
  if (typeof id !== 'string' || !MODULE_ID_PATTERN.test(id)) {
    push('invalid_module_id', 'id', 'Module id must match <family>.<variant> (' + MODULE_ID_PATTERN.source + ')');
    return { descriptor: null, errors };
  }
  const [derivedFamily, derivedVariant] = id.split('.');
  const family = input.family ?? derivedFamily;
  const variant = input.variant ?? derivedVariant;
  if (family !== derivedFamily || variant !== derivedVariant ||
    !MODULE_FAMILY_PATTERN.test(family) || !MODULE_FAMILY_PATTERN.test(variant)) {
    push('module_identity_mismatch', 'family', 'Module id must equal family + "." + variant');
  }
  const kind = input.kind;
  if (!MODULE_KINDS.includes(kind)) {
    push('invalid_module_kind', 'kind', 'Module kind must be "shell" or "content"');
  }

  const version = input.version ?? MODULE_VERSION;
  const contractVersion = input.contractVersion ?? CONTRACT_VERSION;
  const schemaVersion = input.schemaVersion ?? input.propSchema?.version ?? SCHEMA_VERSION;
  const compatibility = checkVersionCompatibility({
    moduleVersion: version,
    contractVersion,
    schemaVersion
  });
  for (const entry of compatibility.errors) {
    push(entry.code, entry.field ?? 'version', entry.message);
  }

  let fieldsInput;
  if (input.fields !== undefined) {
    fieldsInput = input.fields;
  } else if (isPlainObject(input.propSchema) && input.propSchema.fields !== undefined) {
    fieldsInput = input.propSchema.fields;
    if (input.propSchema.schema !== undefined && input.propSchema.schema !== TYPED_SCHEMA_SCHEMA) {
      push('invalid_prop_schema', 'propSchema', 'propSchema must use the closed typed schema format');
    }
    if (input.propSchema.version !== undefined && input.propSchema.version !== schemaVersion) {
      push('module_prop_schema_mismatch', 'propSchema.version', 'propSchema version must equal schemaVersion');
    }
  }
  if (fieldsInput === undefined) {
    push('module_fields_required', 'propSchema', 'Module descriptor requires fields or propSchema');
  }
  let propSchema = null;
  if (fieldsInput !== undefined) {
    try {
      propSchema = compileFieldSchema({ id, version: schemaVersion, fields: fieldsInput });
    } catch (error) {
      push(
        typeof error?.code === 'string' ? error.code : 'invalid_prop_schema',
        'propSchema',
        error instanceof Error ? error.message : 'Invalid prop schema'
      );
    }
  }
  const fieldNames = propSchema ? propSchema.fieldNames : [];

  let bindings = input.bindings ?? [...fieldNames];
  if (!Array.isArray(bindings)) {
    push('invalid_bindings', 'bindings', 'Module bindings must be an array of field names');
    bindings = [];
  } else {
    const seenBindings = new Set();
    for (const binding of bindings) {
      if (typeof binding !== 'string' || !BINDING_PATTERN.test(binding)) {
        push('invalid_binding', 'bindings', 'Binding must be a lowercase field identifier: ' + describeValue(binding));
        continue;
      }
      if (seenBindings.has(binding)) {
        push('duplicate_binding', 'bindings', 'Duplicate binding: ' + safeLabel(binding));
      }
      seenBindings.add(binding);
    }
    for (const fieldName of fieldNames) {
      if (!seenBindings.has(fieldName)) {
        push('binding_missing_field', 'bindings', 'Bindings must include schema field: ' + fieldName);
      }
    }
    for (const binding of seenBindings) {
      const allowed = fieldNames.includes(binding) ||
        SPEC_CONTENT_FIELDS.includes(binding) ||
        binding === 'contactForm';
      if (!allowed) {
        push('binding_not_recognized', 'bindings', 'Binding is not a spec content field or schema field: ' + safeLabel(binding));
      }
    }
  }

  let presetSupport = input.presetSupport ?? [...PRESET_IDS];
  if (!Array.isArray(presetSupport) || presetSupport.length === 0) {
    push('invalid_preset_support', 'presetSupport', 'presetSupport must be a non-empty array of preset ids');
    presetSupport = [];
  } else {
    const seenPresets = new Set();
    for (const preset of presetSupport) {
      if (typeof preset !== 'string' || !PRESET_IDS.includes(preset)) {
        push('invalid_preset_support', 'presetSupport', 'Unknown preset in presetSupport: ' + describeValue(preset));
        continue;
      }
      if (seenPresets.has(preset)) {
        push('duplicate_preset_support', 'presetSupport', 'Duplicate preset in presetSupport: ' + preset);
      }
      seenPresets.add(preset);
    }
    presetSupport = [...seenPresets];
  }

  const defaultPage = input.defaultPage ?? (kind === 'shell' ? 'all' : 'index');
  if (kind === 'shell' && defaultPage !== 'all') {
    push('invalid_default_page', 'defaultPage', 'Shell modules must default to page "all"');
  } else if (kind === 'content' && !PAGE_IDS.includes(defaultPage)) {
    push('invalid_default_page', 'defaultPage', 'Content modules must default to a known page: ' + PAGE_IDS.join(', '));
  }

  let shellSlot = input.shellSlot ?? null;
  if (kind === 'shell') {
    if (shellSlot === null && (family === 'header' || family === 'footer')) shellSlot = family;
    if (!SHELL_SLOTS.includes(shellSlot)) {
      push('shell_slot_required', 'shellSlot', 'Shell modules must declare shellSlot "header" or "footer"');
      shellSlot = null;
    }
  } else if (shellSlot !== null) {
    push('invalid_shell_slot', 'shellSlot', 'Content modules must not declare a shellSlot');
    shellSlot = null;
  }

  let order = input.order;
  if (order === undefined) {
    order = kind === 'shell'
      ? (shellSlot === 'header' ? 'first' : shellSlot === 'footer' ? 'last' : null)
      : family === 'hero'
        ? 'first-content'
        : family === 'contact'
          ? 'last-content'
          : family === 'cta'
            ? 'after-hero-before-contact'
            : null;
  }
  if (order !== null && !MODULE_ORDER_VALUES.includes(order)) {
    push('invalid_module_order', 'order', 'Unsupported module order metadata: ' + describeValue(order));
    order = null;
  }

  const requiresInput = input.requires ?? {};
  let requires = {
    contentFields: Object.freeze([]),
    attachment: null,
    assets: 'none'
  };
  if (!isPlainObject(requiresInput)) {
    push('invalid_module_requires', 'requires', 'Module requires must be an object');
  } else {
    for (const key of Object.keys(requiresInput)) {
      if (!MODULE_REQUIRES_KEYS.includes(key)) {
        push('unknown_module_dependency_field', 'requires.' + key, 'Unknown module dependency field: ' + safeLabel(key));
      }
    }
    let contentFields = requiresInput.contentFields ?? [];
    if (!Array.isArray(contentFields)) {
      push('invalid_content_dependencies', 'requires.contentFields', 'requires.contentFields must be an array');
      contentFields = [];
    } else {
      const seenFields = new Set();
      for (const field of contentFields) {
        if (typeof field !== 'string' || !SPEC_CONTENT_FIELDS.includes(field)) {
          push('invalid_content_dependencies', 'requires.contentFields', 'Unknown content dependency: ' + describeValue(field));
          continue;
        }
        if (seenFields.has(field)) {
          push('duplicate_content_dependency', 'requires.contentFields', 'Duplicate content dependency: ' + field);
        }
        seenFields.add(field);
      }
      contentFields = [...seenFields];
    }
    let attachment = requiresInput.attachment ?? null;
    if (attachment !== null && attachment !== 'contactForm') {
      push('invalid_attachment_dependency', 'requires.attachment', 'Attachment dependency must be null or "contactForm"');
      attachment = null;
    }
    let assets = requiresInput.assets ?? 'none';
    if (assets !== 'none') {
      push('module_asset_dependency_forbidden', 'requires.assets', 'Modules may not require assets while the asset pipeline is disabled');
      assets = 'none';
    }
    requires = {
      contentFields: Object.freeze(contentFields),
      attachment,
      assets
    };
  }

  let label = input.label ?? id;
  if (typeof label !== 'string') {
    push('invalid_module_label', 'label', 'Module label must be plain text');
    label = id;
  } else {
    const checked = validateSafeText(label, { path: 'label', allowEmpty: false, maxChars: 120 });
    if (!checked.ok) {
      push('invalid_module_label', 'label', 'Module label is invalid: ' + checked.errors.map(entry => entry.code).join(', '));
      label = id;
    } else {
      label = checked.value;
    }
  }
  let description = input.description ?? '';
  if (typeof description !== 'string') {
    push('invalid_module_description', 'description', 'Module description must be plain text');
    description = '';
  } else {
    const checked = validateSafeText(description, { path: 'description', allowEmpty: true, maxChars: 500 });
    if (!checked.ok) {
      push('invalid_module_description', 'description', 'Module description is invalid: ' + checked.errors.map(entry => entry.code).join(', '));
      description = '';
    } else {
      description = checked.value;
    }
  }

  if (errors.length > 0 || !propSchema) return { descriptor: null, errors };
  return {
    descriptor: Object.freeze({
      schema: MODULE_DESCRIPTOR_SCHEMA,
      [DESCRIPTOR_VERSION_FIELD]: MODULE_DESCRIPTOR_VERSION,
      id,
      family,
      variant,
      kind,
      label,
      description,
      version,
      contractVersion,
      propSchema,
      bindings: Object.freeze([...bindings]),
      presetSupport: Object.freeze([...presetSupport]),
      defaultPage,
      order,
      shellSlot,
      requires: Object.freeze({
        contentFields: requires.contentFields,
        attachment: requires.attachment,
        assets: requires.assets
      })
    }),
    errors: []
  };
}

export function validateModuleDescriptor(input, { path = 'module' } = {}) {
  const { descriptor, errors } = normalizeDescriptor(input, path);
  return Object.freeze({
    ok: errors.length === 0,
    descriptor,
    errors: Object.freeze(errors)
  });
}

export function defineModuleDescriptor(input) {
  const result = validateModuleDescriptor(input);
  if (!result.ok) {
    const first = result.errors[0];
    throw new ModuleRegistrationError(first.code, first.message, result.errors);
  }
  return result.descriptor;
}

const ORDER_BY_FAMILY = Object.freeze({
  header: 'first',
  footer: 'last',
  hero: 'first-content',
  contact: 'last-content',
  cta: 'after-hero-before-contact'
});

function translateWs3Field(definition) {
  const common = { required: definition.required === true };
  if (definition.description !== undefined) common.description = definition.description;
  if (definition.source !== undefined) common.source = definition.source;
  if (definition.defaultValue !== undefined) common.defaultValue = definition.defaultValue;
  if (definition.type === 'text') {
    return {
      type: 'text',
      ...common,
      minChars: definition.minChars ?? 0,
      maxChars: definition.maxChars ?? 1000,
      allowEmpty: definition.allowEmpty ?? !definition.required
    };
  }
  if (definition.type === 'textArray') {
    return {
      type: 'textArray',
      ...common,
      minItems: definition.minItems ?? 0,
      maxItems: definition.maxItems ?? 12,
      itemMinChars: definition.itemMinChars ?? 1,
      itemMaxChars: definition.itemMaxChars ?? 120,
      itemCodePrefix: 'service'
    };
  }
  if (definition.type === 'email') {
    return {
      type: 'email',
      ...common,
      maxChars: definition.maxChars ?? 254,
      allowEmpty: definition.allowEmpty === true,
      errorPrefix: 'contact_email'
    };
  }
  if (definition.type === 'contactForm') {
    return { type: 'contactForm', ...common };
  }
  throw new TypeError('Unsupported WS3 prop field type: ' + describeValue(definition.type));
}

function buildBuiltInModule(variant) {
  const ws3Schema = MODULE_PROP_SCHEMAS[variant.id];
  if (!ws3Schema) throw new Error('Missing WS3 prop schema for ' + variant.id);
  const fields = {};
  for (const [name, definition] of Object.entries(ws3Schema.fields)) {
    fields[name] = translateWs3Field(definition);
  }
  return defineModuleDescriptor({
    id: variant.id,
    family: variant.family,
    variant: variant.variant,
    kind: variant.kind,
    label: variant.label,
    description: variant.description,
    version: MODULE_MANIFEST_VERSION,
    contractVersion: CONTRACT_VERSION,
    schemaVersion: ws3Schema.version,
    fields,
    bindings: [...variant.bindings],
    presetSupport: PRESET_IDS.filter(preset => PRESETS[preset].supportedModuleIds.includes(variant.id)),
    defaultPage: variant.defaultPage,
    order: variant.order ?? ORDER_BY_FAMILY[variant.family] ?? null,
    shellSlot: variant.kind === 'shell' ? variant.family : null,
    requires: {
      contentFields: [...variant.requiresContent],
      attachment: variant.id === 'contact.form' ? 'contactForm' : null,
      assets: 'none'
    }
  });
}

export const BUILT_IN_MODULES = Object.freeze(MODULE_VARIANTS.map(buildBuiltInModule));

export function registryDigest(modulesOrRegistry) {
  let modules;
  if (Array.isArray(modulesOrRegistry)) modules = modulesOrRegistry;
  else if (isPlainObject(modulesOrRegistry) && Array.isArray(modulesOrRegistry.modules)) {
    modules = modulesOrRegistry.modules;
  } else {
    throw new TypeError('registryDigest expects a module array or module registry');
  }
  const sorted = [...modules].sort((a, b) => String(a?.id).localeCompare(String(b?.id)));
  return sha256Hex(canonicalJson(sorted));
}

export function createModuleRegistry(modules = BUILT_IN_MODULES, options = {}) {
  if (!isPlainObject(options)) throw new TypeError('createModuleRegistry options must be an object');
  for (const key of Object.keys(options)) {
    if (!['id', 'version', 'contractVersion'].includes(key)) {
      throw new TypeError('Unknown createModuleRegistry option: ' + describeValue(key));
    }
  }
  const id = options.id ?? DEFAULT_REGISTRY_ID;
  if (typeof id !== 'string' || id.length === 0 || id.length > 120) {
    throw new TypeError('Registry id must be a bounded non-empty string');
  }
  const version = options.version ?? MODULE_REGISTRY_VERSION;
  if (version !== MODULE_REGISTRY_VERSION) {
    throw new ModuleRegistrationError(
      'registry_version_unsupported',
      'Registry version ' + describeValue(version) + ' is not supported (supported: ' + MODULE_REGISTRY_VERSION + ')'
    );
  }
  const contractVersion = options.contractVersion ?? CONTRACT_VERSION;
  if (!SUPPORTED_CONTRACT_VERSIONS.includes(contractVersion)) {
    throw new ModuleRegistrationError(
      'contract_version_unsupported',
      'Contract version ' + describeValue(contractVersion) + ' is not supported (supported: ' +
        SUPPORTED_CONTRACT_VERSIONS.join(', ') + ')'
    );
  }
  if (!Array.isArray(modules)) {
    throw new ModuleRegistrationError('invalid_registry_modules', 'Registry modules must be an array of descriptors');
  }
  const errors = [];
  const descriptors = [];
  const seen = new Set();
  modules.forEach((input, index) => {
    const path = 'modules[' + index + ']';
    const result = validateModuleDescriptor(input, { path });
    if (!result.ok) {
      errors.push(...result.errors);
      return;
    }
    if (seen.has(result.descriptor.id)) {
      errors.push(registrationError(
        'duplicate_module_id',
        path + '.id',
        'Duplicate registered module id: ' + result.descriptor.id,
        null,
        result.descriptor.id
      ));
      return;
    }
    seen.add(result.descriptor.id);
    descriptors.push(result.descriptor);
  });
  if (errors.length > 0) {
    throw new ModuleRegistrationError(errors[0].code, errors[0].message, errors);
  }
  const frozenDescriptors = Object.freeze(descriptors);
  const map = new Map(descriptors.map(descriptor => [descriptor.id, descriptor]));
  const digest = registryDigest(frozenDescriptors);
  const registry = {
    schema: MODULE_REGISTRY_SCHEMA,
    version,
    contractVersion,
    id,
    modules: frozenDescriptors,
    moduleIds: Object.freeze(descriptors.map(descriptor => descriptor.id)),
    digest,
    has(moduleId) {
      return typeof moduleId === 'string' && map.has(moduleId);
    },
    get(moduleId) {
      return typeof moduleId === 'string' ? (map.get(moduleId) ?? null) : null;
    },
    list() {
      return frozenDescriptors;
    }
  };
  Object.defineProperty(registry, REGISTRY_BRAND, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false
  });
  return Object.freeze(registry);
}

export const DEFAULT_MODULE_REGISTRY = createModuleRegistry(BUILT_IN_MODULES, {
  id: DEFAULT_REGISTRY_ID
});

export function validateModuleRegistry(registry) {
  const errors = [];
  const push = (code, path, message, hint = null) => {
    errors.push(registrationError(code, path, message, hint));
  };
  if (!isPlainObject(registry) || registry[REGISTRY_BRAND] !== true) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([
        registrationError('invalid_registry', 'registry', 'Registry must be created with createModuleRegistry or extendModuleRegistry')
      ])
    });
  }
  if (registry.schema !== MODULE_REGISTRY_SCHEMA) push('invalid_registry_schema', 'registry.schema', 'Invalid registry schema');
  if (registry.version !== MODULE_REGISTRY_VERSION) {
    push('registry_version_unsupported', 'registry.version', 'Unsupported registry version');
  }
  if (!SUPPORTED_CONTRACT_VERSIONS.includes(registry.contractVersion)) {
    push('contract_version_unsupported', 'registry.contractVersion', 'Unsupported registry contract version');
  }
  if (!Array.isArray(registry.modules) || registry.modules.length === 0) {
    push('invalid_registry_modules', 'registry.modules', 'Registry must contain at least one module descriptor');
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const seen = new Set();
  registry.modules.forEach((descriptor, index) => {
    const path = 'registry.modules[' + index + ']';
    if (!isPlainObject(descriptor) || descriptor.schema !== MODULE_DESCRIPTOR_SCHEMA) {
      push('invalid_module_descriptor', path, 'Registry entry must be a module descriptor');
      return;
    }
    if (seen.has(descriptor.id)) push('duplicate_module_id', path + '.id', 'Duplicate registered module id: ' + safeLabel(descriptor.id));
    seen.add(descriptor.id);
    const compatibility = checkVersionCompatibility({
      moduleVersion: descriptor.version,
      contractVersion: descriptor.contractVersion,
      schemaVersion: descriptor.propSchema?.version
    });
    for (const entry of compatibility.errors) {
      push(entry.code, path + '.' + (entry.field ?? 'version'), entry.message);
    }
    if (!descriptor.propSchema || descriptor.propSchema.schema !== TYPED_SCHEMA_SCHEMA) {
      push('invalid_prop_schema', path + '.propSchema', 'Descriptor must carry a compiled typed schema');
    }
  });
  if (typeof registry.digest !== 'string' || registry.digest !== registryDigest(registry.modules)) {
    push('registry_digest_mismatch', 'registry.digest', 'Registry digest does not match its descriptors');
  }
  if (typeof registry.has !== 'function' || typeof registry.get !== 'function') {
    push('invalid_registry', 'registry', 'Registry must expose has/get lookups');
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function isModuleRegistry(registry) {
  return validateModuleRegistry(registry).ok;
}

export function describeRegistry(registry) {
  const validation = validateModuleRegistry(registry);
  if (!validation.ok) {
    const first = validation.errors[0];
    throw new ModuleRegistrationError(first.code, first.message, validation.errors);
  }
  return Object.freeze({
    schema: registry.schema,
    version: registry.version,
    contractVersion: registry.contractVersion,
    id: registry.id,
    moduleIds: Object.freeze([...registry.moduleIds]),
    moduleCount: registry.modules.length,
    digest: registry.digest
  });
}

export function getRegisteredModule(registry, moduleId) {
  const validation = validateModuleRegistry(registry);
  if (!validation.ok) {
    const first = validation.errors[0];
    throw new ModuleRegistrationError(first.code, first.message, validation.errors);
  }
  return registry.get(moduleId);
}

export function listRegisteredModules(registry) {
  const validation = validateModuleRegistry(registry);
  if (!validation.ok) {
    const first = validation.errors[0];
    throw new ModuleRegistrationError(first.code, first.message, validation.errors);
  }
  return registry.list();
}

export function extendModuleRegistry(base, additions, options = {}) {
  const validation = validateModuleRegistry(base);
  if (!validation.ok) {
    const first = validation.errors[0];
    throw new ModuleRegistrationError(first.code, first.message, validation.errors);
  }
  if (!Array.isArray(additions)) {
    throw new ModuleRegistrationError('invalid_registry_modules', 'Additional modules must be an array');
  }
  return createModuleRegistry([...base.modules, ...additions], {
    id: options.id ?? base.id + '+extended',
    version: base.version,
    contractVersion: base.contractVersion
  });
}

export function describeModuleDescriptor(descriptor) {
  if (!isPlainObject(descriptor) || descriptor.schema !== MODULE_DESCRIPTOR_SCHEMA) {
    throw new TypeError('describeModuleDescriptor expects a module descriptor');
  }
  return Object.freeze({
    schema: descriptor.schema,
    descriptorVersion: descriptor.descriptorVersion,
    id: descriptor.id,
    family: descriptor.family,
    variant: descriptor.variant,
    kind: descriptor.kind,
    label: descriptor.label,
    description: descriptor.description,
    version: descriptor.version,
    contractVersion: descriptor.contractVersion,
    propSchema: describeTypedSchema(descriptor.propSchema),
    bindings: descriptor.bindings,
    presetSupport: descriptor.presetSupport,
    defaultPage: descriptor.defaultPage,
    order: descriptor.order,
    shellSlot: descriptor.shellSlot,
    requires: descriptor.requires
  });
}
