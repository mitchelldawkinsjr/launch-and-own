// WS6 module dependency planning (M2 hub #313, work thread #332).
//
// Separates hard module dependencies (requires.contentFields, contactForm
// attachment, shell slots) from optional content dependencies bound by a
// module (tagline, about, optional services, contactEmail). Optional fields
// may be blank/omitted and renderers use validated defaults or safe fallbacks
// without inventing facts or contact details. Pure ESM.

import {
  SPEC_CONTENT_FIELDS,
  DEFAULT_MODULE_REGISTRY,
  makeError,
  safeLabel
} from '../ws5-implement/index.mjs';
import { validateContactFormAttachment } from '../../../../src/ws3-define/index.mjs';
import {
  DEPENDENCY_PLAN_SCHEMA,
  DEPENDENCY_PLAN_VERSION
} from './contract.mjs';

export const OPTIONAL_CONTENT_FIELDS = Object.freeze([
  'services',
  'tagline',
  'about',
  'contactEmail'
]);
export const REQUIRED_SPEC_FIELDS = Object.freeze(['name']);

export const OPTIONAL_DEPENDENCY_FALLBACKS = Object.freeze({
  services: 'Validated module descriptors declare services as required when a module needs them; otherwise an empty list renders no invented services.',
  tagline: 'Validated normalized spec supplies the legacy default tagline when omitted; an explicitly blank tagline falls back to the business name in headings.',
  about: 'Validated normalized spec supplies the legacy default about copy when omitted; an explicitly blank about copy is omitted rather than invented.',
  contactEmail: 'Blank contactEmail renders a safe placeholder or omits the mailto action; no fabricated contact detail is emitted.'
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function contentValuePresent(value) {
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === 'string' && value.trim().length > 0;
}

export function describeModuleDependencies(descriptor) {
  if (!isPlainObject(descriptor)) throw new TypeError('describeModuleDependencies expects a module descriptor');
  const bindings = Array.isArray(descriptor.bindings) ? descriptor.bindings : [];
  const requires = isPlainObject(descriptor.requires) ? descriptor.requires : {};
  const requiredContentFields = Array.isArray(requires.contentFields) ? [...requires.contentFields] : [];
  const optionalContentFields = bindings.filter(binding =>
    OPTIONAL_CONTENT_FIELDS.includes(binding) && !requiredContentFields.includes(binding)
  );
  const requiredSpecFields = bindings.filter(binding => REQUIRED_SPEC_FIELDS.includes(binding));
  return Object.freeze({
    required: Object.freeze({
      contentFields: Object.freeze(requiredContentFields),
      specFields: Object.freeze(requiredSpecFields),
      attachment: requires.attachment ?? null,
      shell: Object.freeze(descriptor.kind === 'content' ? ['header', 'footer'] : [])
    }),
    optional: Object.freeze(optionalContentFields.map(field => Object.freeze({
      field,
      fallback: OPTIONAL_DEPENDENCY_FALLBACKS[field] ?? 'Optional binding omitted when unavailable.'
    }))),
    assets: requires.assets ?? 'none'
  });
}

function shellSatisfied(normalized, registry, slotFamily) {
  if (!normalized || !Array.isArray(normalized.modules)) return false;
  return normalized.modules.some(entry => {
    const descriptor = registry.get(entry.id);
    return descriptor && descriptor.kind === 'shell' && descriptor.shellSlot === slotFamily;
  });
}

export function buildModuleDependencyPlan(validation, {
  registry = DEFAULT_MODULE_REGISTRY,
  contactForm
} = {}) {
  const errors = [];
  const missing = [];
  const modules = [];
  const normalized = isPlainObject(validation?.normalized) ? validation.normalized : null;
  const validatedModules = Array.isArray(validation?.modules) ? validation.modules : [];
  let optionalDependencyCount = 0;
  let fallbackCount = 0;

  const pushMissing = (entry, dependency, field, path) => {
    missing.push(Object.freeze({
      moduleIndex: Number.isInteger(entry.index) ? entry.index : null,
      moduleId: entry.id ?? null,
      dependency,
      field: field ?? null
    }));
    errors.push(makeError({
      code: 'missing_module_dependency',
      message: 'Module ' + safeLabel(entry.id ?? 'unknown') + ' is missing required dependency ' +
        (field ?? dependency) + ' at modules[' + entry.index + ']',
      path: path ?? ('spec.modules[' + entry.index + ']'),
      field: field ?? dependency,
      page: entry.page ?? null,
      moduleIndex: Number.isInteger(entry.index) ? entry.index : null,
      moduleId: typeof entry.id === 'string' ? entry.id : null,
      hint: 'Provide the dependency in the validated spec or attach a validated contactForm before composing.'
    }));
  };

  for (const entry of validatedModules) {
    const descriptor = typeof entry.id === 'string' ? registry.get(entry.id) : null;
    if (!descriptor) continue;
    const described = describeModuleDependencies(descriptor);
    const requiredContentFields = described.required.contentFields.map(field => {
      const value = normalized && Object.hasOwn(normalized, field) ? normalized[field] : undefined;
      const satisfied = contentValuePresent(value);
      if (!satisfied) pushMissing(entry, 'contentField', field, 'spec.' + field);
      return Object.freeze({ field, satisfied });
    });

    const requiredSpecFields = described.required.specFields.map(field => {
      const value = normalized && Object.hasOwn(normalized, field) ? normalized[field] : undefined;
      const satisfied = contentValuePresent(value);
      if (!satisfied) pushMissing(entry, 'specField', field, 'spec.' + field);
      return Object.freeze({ field, satisfied });
    });

    let attachment = null;
    if (described.required.attachment === 'contactForm') {
      const checked = validateContactFormAttachment(contactForm, { path: 'contactForm' });
      attachment = Object.freeze({ kind: 'contactForm', satisfied: checked.ok });
      if (!checked.ok) pushMissing(entry, 'attachment', 'contactForm', 'spec.modules[' + entry.index + ']');
    }

    const shell = described.required.shell.map(slotFamily => {
      const satisfied = shellSatisfied(normalized, registry, slotFamily);
      if (!satisfied) pushMissing(entry, 'shell', slotFamily, 'spec.modules');
      return Object.freeze({ slot: slotFamily, satisfied });
    });

    const optional = described.optional.map(dependency => {
      const value = normalized && Object.hasOwn(normalized, dependency.field)
        ? normalized[dependency.field]
        : undefined;
      const blank = !contentValuePresent(value);
      if (blank) fallbackCount += 1;
      optionalDependencyCount += 1;
      return Object.freeze({
        field: dependency.field,
        fallback: dependency.fallback,
        satisfied: !blank,
        fallbackUsed: blank
      });
    });

    const moduleSatisfied = requiredContentFields.every(item => item.satisfied) &&
      requiredSpecFields.every(item => item.satisfied) &&
      (!attachment || attachment.satisfied) &&
      shell.every(item => item.satisfied);

    modules.push(Object.freeze({
      index: entry.index,
      id: entry.id,
      family: descriptor.family,
      kind: descriptor.kind,
      page: entry.page ?? descriptor.defaultPage,
      required: Object.freeze({
        contentFields: Object.freeze(requiredContentFields),
        specFields: Object.freeze(requiredSpecFields),
        attachment,
        shell: Object.freeze(shell)
      }),
      optional: Object.freeze(optional),
      satisfied: moduleSatisfied
    }));
  }

  return Object.freeze({
    schema: DEPENDENCY_PLAN_SCHEMA,
    version: DEPENDENCY_PLAN_VERSION,
    modules: Object.freeze(modules),
    missing: Object.freeze(missing),
    errors: Object.freeze(errors),
    optionalContentFields: OPTIONAL_CONTENT_FIELDS,
    requiredSpecFields: REQUIRED_SPEC_FIELDS,
    contentFieldVocabulary: SPEC_CONTENT_FIELDS,
    summary: Object.freeze({
      moduleCount: modules.length,
      modulesSatisfied: modules.filter(entry => entry.satisfied).length,
      requiredDependencyCount: modules.reduce((total, entry) =>
        total + entry.required.contentFields.length + entry.required.specFields.length +
        entry.required.shell.length + (entry.required.attachment ? 1 : 0), 0),
      optionalDependencyCount,
      fallbackCount,
      missingCount: missing.length
    })
  });
}
