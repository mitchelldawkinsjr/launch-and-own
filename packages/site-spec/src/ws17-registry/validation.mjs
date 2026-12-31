// WS17 registry reconciliation validation and report (M3 hub #313, work
// thread #361).
//
// Validates the reconciled 35-variant registry, both-preset fixtures,
// dependency declarations, versions, deterministic IDs, token contrast,
// duplication/template uniqueness and per-module isolated rendering. Pure ESM.

import {
  MODULE_ID_PATTERN,
  MODULE_FAMILY_PATTERN,
  canonicalJson,
  deriveInstanceId,
  sha256Hex,
  validateInstanceId
} from '../../../../src/ws2-define/index.mjs';
import {
  DEFAULT_MODULE_REGISTRY,
  FIELD_TYPE_IDS,
  SPEC_CONTENT_FIELDS,
  checkVersionCompatibility,
  describeModuleDescriptor,
  describeRegistry,
  validateModuleRegistry
} from '../ws5-implement/index.mjs';
import {
  describeModuleDependencies
} from '../ws6-implement/index.mjs';
import {
  CONTRAST_CONTRACT,
  DESIGN_TOKEN_NAMES,
  evaluateTokenContrast,
  resolveAppearance
} from '../../design-system/index.mjs';
import {
  ws7,
  ws8,
  ws11,
  ws12,
  ws13,
  ws14,
  ws15,
  ws16
} from './repository.mjs';

const {
  WS7_DEPENDENCIES,
  WS7_MODULE_REGISTRY,
  WS7_VERSION
} = ws7;
const {
  WS8_DEPENDENCIES,
  WS8_MODULE_REGISTRY,
  WS8_VERSION
} = ws8;
const {
  WS11_FOUNDATION_EXPECTATIONS,
  WS11_FOUNDATION_VARIANT_IDS,
  WS11_PLANNED_VARIANT_IDS,
  WS11_PLANNED_VARIANTS,
  buildCatalogCompletionMatrix
} = ws11;
const {
  WS12_DEPENDENCIES,
  WS12_MODULE_REGISTRY,
  WS12_VARIANT_IDS,
  WS12_VERSION
} = ws12;
const {
  WS13_DEPENDENCIES,
  WS13_MODULE_REGISTRY,
  WS13_VERSION
} = ws13;
const {
  WS14_MODULE_REGISTRY
} = ws14;
const {
  WS15_DEPENDENCIES,
  WS15_MODULE_REGISTRY,
  WS15_VERSION
} = ws15;
const {
  WS16_DEPENDENCIES,
  WS16_MODULE_REGISTRY,
  WS16_VERSION
} = ws16;
import {
  WS17_CONTRACT,
  WS17_DEPENDENCIES,
  WS17_EXPORT_NOTICE,
  WS17_FIXTURE_SCHEMA,
  WS17_FIXTURE_VERSION,
  WS17_FOUNDATION_VARIANT_COUNT,
  WS17_ISOLATION,
  WS17_NEW_VARIANT_COUNT,
  WS17_PRESET_APPEARANCES,
  WS17_REPORT_SCHEMA,
  WS17_REPORT_VERSION,
  WS17_SLICE_DEFINITIONS,
  WS17_TOTAL_FAMILY_COUNT,
  WS17_TOTAL_VARIANT_COUNT,
  WS17_TOKEN_COUNT
} from './contract.mjs';
import {
  WS17_FAMILY_IDS,
  WS17_FOUNDATION_IDS,
  WS17_LIBRARY_BY_ID,
  WS17_MODULE_DESCRIPTORS,
  WS17_MODULE_REGISTRY,
  WS17_NEW_VARIANT_IDS,
  WS17_PLANNED_BY_ID,
  WS17_RENDERERS,
  WS17_SOURCE_BY_ID,
  WS17_SOURCE_DESCRIPTOR_BY_ID,
  WS17_SOURCE_ENTRIES,
  WS17_VARIANT_IDS,
  describeWs17Descriptor,
  getWs17PropsMode
} from './registry.mjs';
import {
  getWs17StyleContribution
} from './styles.mjs';
import {
  validateWs17ModuleFixtures
} from './fixtures.mjs';
import {
  renderIsolatedModule
} from './render.mjs';
import {
  buildWs17Catalog
} from './catalog.mjs';

function error(code, path, message, moduleId = null) {
  return Object.freeze({
    code,
    path,
    message,
    moduleId: typeof moduleId === 'string' ? moduleId : null
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function section(ok, errors, extra = {}) {
  return Object.freeze({
    ok: Boolean(ok) && errors.length === 0,
    errorCount: errors.length,
    errors: Object.freeze(errors),
    ...extra
  });
}

export function findDuplicateRendererFunctions(entries) {
  const normalized = Array.isArray(entries)
    ? entries
    : Object.entries(entries ?? {});
  const byFunction = new Map();
  const duplicates = [];
  for (const [id, fn] of normalized) {
    if (typeof fn !== 'function') continue;
    if (!byFunction.has(fn)) byFunction.set(fn, []);
    byFunction.get(fn).push(id);
  }
  for (const ids of byFunction.values()) {
    if (ids.length > 1) duplicates.push(Object.freeze([...ids]));
  }
  return Object.freeze(duplicates);
}

export function findDuplicateLayouts(caseResults) {
  const bySkeleton = new Map();
  const duplicates = [];
  for (const result of caseResults) {
    const key = result.preset + '|' + result.skeleton;
    if (!bySkeleton.has(key)) bySkeleton.set(key, []);
    bySkeleton.get(key).push(result.moduleId);
  }
  for (const [key, ids] of bySkeleton.entries()) {
    if (ids.length > 1) {
      duplicates.push(Object.freeze({
        preset: key.slice(0, key.indexOf('|')),
        moduleIds: Object.freeze([...new Set(ids)]),
        skeletonDigest: sha256Hex(key.slice(key.indexOf('|') + 1))
      }));
    }
  }
  return Object.freeze(duplicates);
}

function registrySection() {
  const errors = [];
  const registryCheck = validateModuleRegistry(WS17_MODULE_REGISTRY);
  if (!registryCheck.ok) {
    for (const entry of registryCheck.errors) errors.push(error(entry.code, 'registry', entry.message));
  }
  if (WS17_MODULE_REGISTRY.modules.length !== WS17_TOTAL_VARIANT_COUNT) {
    errors.push(error('variant_count_mismatch', 'registry', 'Reconciled registry must contain ' + WS17_TOTAL_VARIANT_COUNT + ' variants'));
  }
  if (WS17_VARIANT_IDS.length !== WS17_TOTAL_VARIANT_COUNT) {
    errors.push(error('variant_id_count_mismatch', 'registry', 'Reconciled variant id table must contain ' + WS17_TOTAL_VARIANT_COUNT + ' ids'));
  }
  if (WS17_FAMILY_IDS.length !== WS17_TOTAL_FAMILY_COUNT) {
    errors.push(error('family_count_mismatch', 'registry', 'Reconciled registry must span ' + WS17_TOTAL_FAMILY_COUNT + ' families'));
  }
  if (WS17_FOUNDATION_IDS.length !== WS17_FOUNDATION_VARIANT_COUNT) {
    errors.push(error('foundation_count_mismatch', 'registry', 'Reconciled registry must carry ' + WS17_FOUNDATION_VARIANT_COUNT + ' foundation variants'));
  }
  if (WS17_NEW_VARIANT_IDS.length !== WS17_NEW_VARIANT_COUNT) {
    errors.push(error('new_variant_count_mismatch', 'registry', 'Reconciled registry must carry ' + WS17_NEW_VARIANT_COUNT + ' new variants'));
  }
  if (DEFAULT_MODULE_REGISTRY.modules.length !== 14) {
    errors.push(error('default_registry_mutated', 'defaultRegistry', 'Frozen default registry must remain at 14 built-in modules'));
  }
  if (!validateModuleRegistry(DEFAULT_MODULE_REGISTRY).ok) {
    errors.push(error('default_registry_invalid', 'defaultRegistry', 'Frozen default registry failed validation'));
  }
  for (const id of WS17_NEW_VARIANT_IDS) {
    if (DEFAULT_MODULE_REGISTRY.has(id)) {
      errors.push(error('default_registry_contains_m3_variant', 'defaultRegistry.' + id, 'Default registry must not contain reconciled M3 variant ' + id, id));
    }
  }
  const sliceReports = [];
  for (const definition of WS17_SLICE_DEFINITIONS) {
    const source = WS17_SOURCE_ENTRIES.filter(entry => entry.sliceKey === definition.key);
    if (source.length !== definition.expectedCount) {
      errors.push(error('slice_variant_count_mismatch', definition.key, definition.key + ' expected ' + definition.expectedCount + ' variants, found ' + source.length));
    }
    const sliceRegistry = definition.key === 'ws7'
      ? WS7_MODULE_REGISTRY
      : definition.key === 'ws8'
        ? WS8_MODULE_REGISTRY
        : definition.key === 'ws12'
          ? WS12_MODULE_REGISTRY
          : definition.key === 'ws13'
            ? WS13_MODULE_REGISTRY
            : definition.key === 'ws14'
              ? WS14_MODULE_REGISTRY
              : definition.key === 'ws15'
                ? WS15_MODULE_REGISTRY
                : WS16_MODULE_REGISTRY;
    const sliceCheck = validateModuleRegistry(sliceRegistry);
    if (!sliceCheck.ok) {
      for (const entry of sliceCheck.errors) errors.push(error(entry.code, definition.key + '.registry', entry.message));
    }
    for (const entry of source) {
      if (!sliceRegistry.has(entry.descriptor.id)) {
        errors.push(error('slice_registry_missing_variant', definition.key, definition.key + ' registry is missing ' + entry.descriptor.id, entry.descriptor.id));
      }
      if (WS17_SOURCE_DESCRIPTOR_BY_ID[entry.descriptor.id] !== entry.descriptor) {
        errors.push(error('source_descriptor_not_reused', entry.descriptor.id, 'Reconciled descriptor must reuse the live slice descriptor object', entry.descriptor.id));
      }
    }
    sliceReports.push(Object.freeze({
      key: definition.key,
      library: definition.library,
      streamId: definition.streamId,
      variantCount: source.length,
      registryId: sliceRegistry.id,
      valid: sliceCheck.ok
    }));
  }
  const catalog = buildWs17Catalog();
  if (!catalog.comparison.matchesWs11Catalog) {
    errors.push(error('ws11_catalog_mismatch', 'catalog', 'Reconciled catalog must match the WS11 35-variant / 18-family catalog matrix'));
  }
  return section(errors.length === 0, errors, {
    registry: describeRegistry(WS17_MODULE_REGISTRY),
    variantCount: WS17_MODULE_REGISTRY.modules.length,
    familyCount: WS17_FAMILY_IDS.length,
    foundationCount: WS17_FOUNDATION_IDS.length,
    newVariantCount: WS17_NEW_VARIANT_IDS.length,
    defaultRegistry: describeRegistry(DEFAULT_MODULE_REGISTRY),
    slices: Object.freeze(sliceReports),
    catalogMatchesWs11: catalog.comparison.matchesWs11Catalog
  });
}

function schemaFixturesSection(fixtureSet) {
  const validation = validateWs17ModuleFixtures(fixtureSet);
  const errors = [...validation.errors];
  if (validation.caseCount !== validation.expectedCaseCount && validation.ok) {
    errors.push(error('fixture_count_mismatch', 'cases', 'Expected ' + validation.expectedCaseCount + ' fixture cases, found ' + validation.caseCount));
  }
  return section(errors.length === 0, errors, {
    schema: validation.schema,
    version: validation.version,
    caseCount: validation.caseCount,
    expectedCaseCount: validation.expectedCaseCount,
    countsByVariant: validation.countsByVariant,
    countsByPreset: validation.countsByPreset,
    casesValidated: validation.ok
  });
}

function dependencyChecksForDescriptor(descriptor) {
  const errors = [];
  const descriptorPath = 'descriptors.' + descriptor.id;
  if (descriptor.requires.assets !== 'none') {
    errors.push(error('asset_dependency_forbidden', descriptorPath + '.requires.assets', 'Module descriptors may not require assets while the pipeline is disabled', descriptor.id));
  }
  if (descriptor.requires.attachment !== null && descriptor.requires.attachment !== 'contactForm') {
    errors.push(error('invalid_attachment_dependency', descriptorPath + '.requires.attachment', 'Attachment dependency must be null or contactForm', descriptor.id));
  }
  const seen = new Set();
  for (const field of descriptor.requires.contentFields) {
    if (!SPEC_CONTENT_FIELDS.includes(field)) {
      errors.push(error('invalid_content_dependency', descriptorPath + '.requires.contentFields', 'Unknown content dependency: ' + field, descriptor.id));
    }
    if (seen.has(field)) {
      errors.push(error('duplicate_content_dependency', descriptorPath + '.requires.contentFields', 'Duplicate content dependency: ' + field, descriptor.id));
    }
    seen.add(field);
  }
  const fieldNames = descriptor.propSchema.fieldNames;
  for (const binding of descriptor.bindings) {
    if (!fieldNames.includes(binding) && !SPEC_CONTENT_FIELDS.includes(binding) && binding !== 'contactForm') {
      errors.push(error('binding_not_recognized', descriptorPath + '.bindings', 'Binding is not a schema field or spec content field: ' + binding, descriptor.id));
    }
  }
  for (const field of descriptor.requires.contentFields) {
    if (!descriptor.bindings.includes(field)) {
      errors.push(error('required_field_not_bound', descriptorPath + '.requires.contentFields', 'Required content field is not bound: ' + field, descriptor.id));
    }
  }
  const planned = WS17_PLANNED_BY_ID[descriptor.id];
  if (planned) {
    if (!sameJson([...descriptor.requires.contentFields], [...planned.requiredContentFields])) {
      errors.push(error('planned_dependency_mismatch', descriptorPath + '.requires.contentFields', 'Descriptor content dependencies must match WS11 design spec', descriptor.id));
    }
    if (!planned.bindings.every(binding => descriptor.bindings.includes(binding))) {
      errors.push(error('planned_binding_mismatch', descriptorPath + '.bindings', 'Descriptor bindings must include every WS11 planned binding', descriptor.id));
    }
  }
  const dependencyDescription = describeModuleDependencies(descriptor);
  if (!dependencyDescription || dependencyDescription.assets !== 'none') {
    errors.push(error('dependency_plan_invalid', descriptorPath, 'WS6 dependency description must report assets none', descriptor.id));
  }
  return errors;
}

function dependenciesSection(fixtureSet) {
  const errors = [];
  for (const descriptor of WS17_MODULE_DESCRIPTORS) {
    errors.push(...dependencyChecksForDescriptor(descriptor));
  }
  for (const descriptor of WS17_MODULE_DESCRIPTORS) {
    for (const field of descriptor.requires.contentFields) {
      const cases = Array.isArray(fixtureSet?.cases)
        ? fixtureSet.cases.filter(entry => entry && entry.moduleId === descriptor.id)
        : [];
      for (const entry of cases) {
        const value = entry.props && Object.hasOwn(entry.props, field) ? entry.props[field] : undefined;
        const present = Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim().length > 0;
        if (!present) {
          errors.push(error('missing_declared_content_field', 'fixtures.cases[' + fixtureSet.cases.indexOf(entry) + ']', 'Fixture must supply declared content dependency ' + field, descriptor.id));
        }
      }
    }
  }
  const sliceDependencyContracts = [
    { library: 'ws7-implement', value: WS7_DEPENDENCIES },
    { library: 'ws8-implement', value: WS8_DEPENDENCIES },
    { library: 'ws12-shell', value: WS12_DEPENDENCIES },
    { library: 'ws13-service', value: WS13_DEPENDENCIES },
    { library: 'ws15-conversion', value: WS15_DEPENDENCIES },
    { library: 'ws16-people', value: WS16_DEPENDENCIES }
  ];
  const coreRequires = ['ws2-define@1', 'ws3-define@1', 'ws4-design-system@1', 'ws5-implement@1', 'ws6-implement@1'];
  const declared = [];
  for (const entry of sliceDependencyContracts) {
    const path = 'dependencies.' + entry.library;
    const value = entry.value;
    if (!isPlainObject(value)) {
      errors.push(error('dependency_contract_missing', path, 'Slice dependency contract must be an object'));
      continue;
    }
    if (typeof value.schema !== 'string' || value.version !== 1) {
      errors.push(error('dependency_contract_version', path, 'Slice dependency contract requires schema and version 1'));
    }
    if (!Array.isArray(value.requires) || !coreRequires.every(required => value.requires.includes(required))) {
      errors.push(error('dependency_requires_incomplete', path + '.requires', 'Slice dependency contract must require shared ws2-ws6 contracts at version 1'));
    }
    if (!Array.isArray(value.requires) || !value.requires.every(item => typeof item === 'string' && /^ws[0-9][a-z0-9-]*@1$/.test(item))) {
      errors.push(error('dependency_requires_unpinned', path + '.requires', 'Dependency requirements must be pinned to version 1'));
    }
    if (!Array.isArray(value.externalRuntimeDependencies) || value.externalRuntimeDependencies.length > 0) {
      errors.push(error('external_dependency_forbidden', path + '.externalRuntimeDependencies', 'No external runtime dependencies are allowed'));
    }
    if (!Array.isArray(value.packageDependenciesAdded) || value.packageDependenciesAdded.length > 0) {
      errors.push(error('package_dependency_forbidden', path + '.packageDependenciesAdded', 'No package dependencies may be added'));
    }
    if (value.buildStep !== 'none') {
      errors.push(error('build_step_forbidden', path + '.buildStep', 'No build step is allowed'));
    }
    for (const key of ['coreNodeBuiltins', 'coreDomGlobals', 'coreNetworkFetch', 'networkRequiredForRendering']) {
      if (value[key] !== false) {
        errors.push(error('dependency_boundary_not_pure', path + '.' + key, 'Dependency contract ' + key + ' must stay false'));
      }
    }
    if (value.assetPipeline !== 'disabled-pending-asset-contract') {
      errors.push(error('asset_pipeline_not_disabled', path + '.assetPipeline', 'Asset pipeline must stay disabled'));
    }
    declared.push(Object.freeze({
      library: entry.library,
      schema: value.schema,
      version: value.version,
      requires: Object.freeze([...value.requires]),
      nodeOnlyAdapters: value.nodeOnlyAdapters ?? null
    }));
  }
  const ws14Source = WS17_SOURCE_ENTRIES.filter(entry => entry.library === 'ws14-trust');
  if (ws14Source.length !== 6) {
    errors.push(error('ws14_source_count', 'dependencies.ws14-trust', 'WS14 must contribute six reconciled variants'));
  }
  if (!Array.isArray(WS17_DEPENDENCIES.externalRuntimeDependencies) || WS17_DEPENDENCIES.externalRuntimeDependencies.length > 0) {
    errors.push(error('ws17_external_dependency_forbidden', 'dependencies.ws17-registry', 'WS17 adds no external runtime dependency'));
  }
  if (WS17_DEPENDENCIES.defaultRegistryMutated !== false || WS17_DEPENDENCIES.networkRequiredForRendering !== false) {
    errors.push(error('ws17_dependency_boundary', 'dependencies.ws17-registry', 'WS17 must not mutate the default registry or require network'));
  }
  return section(errors.length === 0, errors, {
    descriptorCount: WS17_MODULE_DESCRIPTORS.length,
    declaredSliceContracts: Object.freeze(declared),
    undeclaredSliceContracts: Object.freeze(['ws14-trust']),
    ws14SourceCount: ws14Source.length
  });
}

function versioningSection(fixtureSet) {
  const errors = [];
  const descriptors = [];
  for (const descriptor of WS17_MODULE_DESCRIPTORS) {
    const path = 'descriptors.' + descriptor.id;
    if (descriptor.version !== 1) errors.push(error('module_version_unsupported', path + '.version', 'Descriptor module version must be 1', descriptor.id));
    if (descriptor.contractVersion !== 1) errors.push(error('contract_version_unsupported', path + '.contractVersion', 'Descriptor contract version must be 1', descriptor.id));
    if (descriptor.propSchema?.schema !== 'launch-and-own/typed-schema' || descriptor.propSchema?.version !== 1) {
      errors.push(error('typed_schema_version_unsupported', path + '.propSchema', 'Descriptor must use typed-schema version 1', descriptor.id));
    }
    const compatibility = checkVersionCompatibility({
      moduleVersion: descriptor.version,
      contractVersion: descriptor.contractVersion,
      schemaVersion: descriptor.propSchema?.version
    });
    if (!compatibility.ok) {
      for (const entry of compatibility.errors) {
        errors.push(error(entry.code, path + '.' + (entry.field ?? 'version'), entry.message, descriptor.id));
      }
    }
    const fieldTypes = Object.values(descriptor.propSchema.fields).map(field => field.type);
    for (const type of fieldTypes) {
      if (!FIELD_TYPE_IDS.includes(type)) {
        errors.push(error('unknown_field_type', path + '.propSchema', 'Field type is outside the WS5 closed field set: ' + type, descriptor.id));
      }
    }
    descriptors.push(Object.freeze({
      id: descriptor.id,
      version: descriptor.version,
      contractVersion: descriptor.contractVersion,
      schemaVersion: descriptor.propSchema?.version,
      compatible: compatibility.ok
    }));
  }
  if (WS17_MODULE_REGISTRY.schema !== 'launch-and-own/module-registry' ||
    WS17_MODULE_REGISTRY.version !== 1 || WS17_MODULE_REGISTRY.contractVersion !== 1) {
    errors.push(error('registry_version_unsupported', 'registry', 'Reconciled registry must use registry/contract version 1'));
  }
  if (fixtureSet !== undefined) {
    if (fixtureSet?.schema !== WS17_FIXTURE_SCHEMA || fixtureSet?.version !== WS17_FIXTURE_VERSION) {
      errors.push(error('fixture_schema_version_unsupported', 'fixtures', 'Fixture set must use WS17 fixture schema/version 1'));
    }
  }
  if (WS7_VERSION !== 1 || WS8_VERSION !== 1 || WS12_VERSION !== 1 || WS13_VERSION !== 1 ||
    WS15_VERSION !== 1 || WS16_VERSION !== 1) {
    errors.push(error('slice_contract_version', 'slices', 'Every reconciled slice contract must remain at version 1'));
  }
  return section(errors.length === 0, errors, {
    moduleVersion: 1,
    contractVersion: 1,
    schemaVersion: 1,
    registry: Object.freeze({
      schema: WS17_MODULE_REGISTRY.schema,
      version: WS17_MODULE_REGISTRY.version,
      contractVersion: WS17_MODULE_REGISTRY.contractVersion
    }),
    descriptors: Object.freeze(descriptors),
    fixtureSchemaVersion: fixtureSet?.version === WS17_FIXTURE_VERSION ? WS17_FIXTURE_VERSION : null
  });
}

function idsSection() {
  const errors = [];
  const seen = new Set();
  for (const descriptor of WS17_MODULE_DESCRIPTORS) {
    const id = descriptor.id;
    if (seen.has(id)) errors.push(error('duplicate_id', id, 'Duplicate reconciled variant id: ' + id, id));
    seen.add(id);
    if (!MODULE_ID_PATTERN.test(id)) {
      errors.push(error('invalid_id_pattern', id, 'Variant id must match <family>.<variant>', id));
    }
    const [family, variant] = id.split('.');
    if (descriptor.family !== family || descriptor.variant !== variant ||
      !MODULE_FAMILY_PATTERN.test(family) || !MODULE_FAMILY_PATTERN.test(variant)) {
      errors.push(error('id_identity_mismatch', id, 'Variant id must equal family and variant fields', id));
    }
    if (!descriptor.presetSupport.includes('fieldnote') || !descriptor.presetSupport.includes('signal')) {
      errors.push(error('preset_support_incomplete', id, 'Every reconciled variant must support fieldnote and signal', id));
    }
    const planned = WS17_PLANNED_BY_ID[id];
    if (planned) {
      for (const key of ['family', 'variant', 'kind', 'shellSlot', 'order']) {
        if (descriptor[key] !== planned[key]) {
          errors.push(error('planned_metadata_mismatch', id + '.' + key, 'Descriptor ' + key + ' must match the WS11 planned design spec', id));
        }
      }
      if (getWs17PropsMode(id) !== planned.propsMode) {
        errors.push(error('planned_props_mode_mismatch', id + '.propsMode', 'Descriptor props mode must match WS11 plan', id));
      }
    } else {
      const expectation = WS11_FOUNDATION_EXPECTATIONS.find(entry => entry.id === id);
      if (!expectation) {
        errors.push(error('unexpected_foundation_variant', id, 'Variant is neither a WS11 foundation variant nor a planned variant', id));
      } else {
        for (const key of ['family', 'kind', 'shellSlot', 'order']) {
          if (descriptor[key] !== expectation[key]) {
            errors.push(error('foundation_metadata_mismatch', id + '.' + key, 'Foundation descriptor ' + key + ' must match accepted baseline', id));
          }
        }
      }
    }
  }
  const actualIds = [...seen].sort();
  const expectedIds = [...WS11_FOUNDATION_VARIANT_IDS, ...WS11_PLANNED_VARIANT_IDS].sort();
  if (!sameJson(actualIds, expectedIds)) {
    errors.push(error('ws11_id_set_mismatch', 'ids', 'Reconciled ids must match the WS11 foundation + planned set exactly'));
  }
  if (WS17_FOUNDATION_IDS.length !== WS11_FOUNDATION_VARIANT_IDS.length ||
    !WS11_FOUNDATION_VARIANT_IDS.every(id => WS17_FOUNDATION_IDS.includes(id))) {
    errors.push(error('foundation_id_mismatch', 'foundationIds', 'Foundation ids must match the accepted M2 variants'));
  }
  if (WS17_NEW_VARIANT_IDS.length !== WS11_PLANNED_VARIANT_IDS.length ||
    !WS11_PLANNED_VARIANT_IDS.every(id => WS17_NEW_VARIANT_IDS.includes(id))) {
    errors.push(error('new_id_mismatch', 'newIds', 'New variant ids must match the WS11 planned variants'));
  }
  const matrix = buildCatalogCompletionMatrix();
  const matrixIds = matrix.rows.map(row => row.id).sort();
  if (!sameJson(actualIds, matrixIds) || matrix.totalVariants !== WS17_TOTAL_VARIANT_COUNT ||
    matrix.totalFamilies !== WS17_TOTAL_FAMILY_COUNT) {
    errors.push(error('ws11_matrix_mismatch', 'matrix', 'Reconciled ids/families must match the WS11 completion matrix'));
  }
  const idsByFamily = {};
  for (const descriptor of WS17_MODULE_DESCRIPTORS) {
    if (!idsByFamily[descriptor.family]) idsByFamily[descriptor.family] = [];
    idsByFamily[descriptor.family].push(descriptor.id);
  }
  const instanceIds = [];
  const rootId = deriveInstanceId({
    scopeKey: WS17_ISOLATION.scopeKey,
    slot: WS17_ISOLATION.rootSlot,
    moduleId: ''
  });
  for (const descriptor of WS17_MODULE_DESCRIPTORS) {
    const slot = descriptor.kind === 'shell' ? descriptor.shellSlot : WS17_ISOLATION.contentSlot;
    const first = deriveInstanceId({ scopeKey: WS17_ISOLATION.scopeKey, slot, moduleId: descriptor.id });
    const second = deriveInstanceId({ scopeKey: WS17_ISOLATION.scopeKey, slot, moduleId: descriptor.id });
    const other = deriveInstanceId({ scopeKey: 'site:ws17-other-scope', slot, moduleId: descriptor.id });
    if (!validateInstanceId(first)) {
      errors.push(error('invalid_instance_id', descriptor.id, 'Derived instance id is invalid', descriptor.id));
    }
    if (first !== second) {
      errors.push(error('nondeterministic_instance_id', descriptor.id, 'Instance id derivation must be deterministic', descriptor.id));
    }
    if (first === other) {
      errors.push(error('scope_insensitive_instance_id', descriptor.id, 'Different scope keys must derive different instance ids', descriptor.id));
    }
    if (first === rootId) {
      errors.push(error('root_instance_id_collision', descriptor.id, 'Module instance id must not equal the document root id', descriptor.id));
    }
    instanceIds.push(Object.freeze({
      moduleId: descriptor.id,
      slot,
      instanceId: first,
      rootId
    }));
  }
  if (new Set(instanceIds.map(entry => entry.instanceId)).size !== instanceIds.length) {
    errors.push(error('duplicate_instance_id', 'instanceIds', 'Every variant must derive a unique instance id'));
  }
  return section(errors.length === 0, errors, {
    variantIds: Object.freeze([...actualIds]),
    familyIds: WS17_FAMILY_IDS,
    familyCount: WS17_FAMILY_IDS.length,
    idsByFamily: Object.freeze(Object.fromEntries(Object.entries(idsByFamily).map(([family, ids]) => [family, Object.freeze([...ids])]))),
    rootId,
    instanceIds: Object.freeze(instanceIds)
  });
}

function tokenContrastSection() {
  const errors = [];
  if (DESIGN_TOKEN_NAMES.length !== WS17_TOKEN_COUNT) {
    errors.push(error('token_count_mismatch', 'tokens', 'Frozen design token count must remain ' + WS17_TOKEN_COUNT));
  }
  const appearances = [];
  for (const preset of ['fieldnote', 'signal']) {
    for (const colorMode of ['light', 'dark']) {
      for (const density of ['comfortable', 'compact']) {
        const path = 'appearance.' + preset + '.' + colorMode + '.' + density;
        let appearance = null;
        try {
          appearance = resolveAppearance({ preset, colorMode, density });
        } catch (caught) {
          errors.push(error(caught?.code ?? 'appearance_failed', path, caught instanceof Error ? caught.message : 'Appearance resolution failed'));
          continue;
        }
        const contrast = evaluateTokenContrast(appearance.tokens);
        if (!contrast.passes || !appearance.contrast?.passes) {
          errors.push(error('contrast_failed', path, 'Every appearance must pass all WCAG 2.2 AA contrast pairs'));
        }
        if (contrast.pairs.length !== CONTRAST_CONTRACT.pairs.length) {
          errors.push(error('contrast_pair_count_mismatch', path, 'Contrast report must cover every frozen pair'));
        }
        for (const pair of contrast.pairs) {
          if (!pair.passes || pair.ratio < pair.min) {
            errors.push(error('contrast_pair_failed', path + '.' + pair.id, 'Contrast pair ' + pair.id + ' failed: ' + pair.ratio + ' < ' + pair.min));
          }
        }
        if (Object.keys(appearance.tokens).length !== WS17_TOKEN_COUNT) {
          errors.push(error('token_table_incomplete', path, 'Resolved token table must contain exactly ' + WS17_TOKEN_COUNT + ' tokens'));
        }
        appearances.push(Object.freeze({
          preset,
          colorMode,
          density,
          standard: contrast.standard,
          passes: contrast.passes,
          pairCount: contrast.pairs.length,
          minRatio: Math.min(...contrast.pairs.map(pair => pair.ratio)),
          tokenCount: Object.keys(appearance.tokens).length
        }));
      }
    }
  }
  return section(errors.length === 0, errors, {
    standard: CONTRAST_CONTRACT.standard,
    tokenCount: DESIGN_TOKEN_NAMES.length,
    expectedTokenCount: WS17_TOKEN_COUNT,
    pairCount: CONTRAST_CONTRACT.pairs.length,
    appearances: Object.freeze(appearances)
  });
}

function duplicationSection(fixtureSet, renderResults) {
  const errors = [];
  const duplicateIds = WS17_VARIANT_IDS.filter((id, index) => WS17_VARIANT_IDS.indexOf(id) !== index);
  if (duplicateIds.length > 0) {
    errors.push(error('duplicate_id', 'ids', 'Duplicate reconciled variant ids: ' + [...new Set(duplicateIds)].join(', ')));
  }
  const rendererMissing = [];
  for (const entry of WS17_SOURCE_ENTRIES) {
    if (typeof entry.renderer !== 'function') {
      rendererMissing.push(entry.descriptor.id);
      errors.push(error('missing_renderer', entry.descriptor.id, 'Every variant requires a live slice renderer function', entry.descriptor.id));
    }
  }
  if (Object.keys(WS17_RENDERERS).length !== WS17_TOTAL_VARIANT_COUNT) {
    errors.push(error('renderer_table_count', 'renderers', 'Renderer table must carry exactly ' + WS17_TOTAL_VARIANT_COUNT + ' entries'));
  }
  for (const duplicateGroup of findDuplicateRendererFunctions(WS17_RENDERERS)) {
    errors.push(error('duplicate_renderer_function', 'renderers', 'Variants must not share one renderer function: ' + duplicateGroup.join(', ')));
  }
  const descriptorDigests = WS17_VARIANT_IDS.map(id => describeWs17Descriptor(id))
    .map(described => ({ id: described.id, digest: sha256Hex(canonicalJson({
      id: described.id,
      family: described.family,
      variant: described.variant,
      kind: described.kind,
      label: described.label,
      description: described.description,
      propSchema: described.propSchema,
      bindings: described.bindings,
      presetSupport: described.presetSupport,
      defaultPage: described.defaultPage,
      order: described.order,
      shellSlot: described.shellSlot,
      requires: described.requires
    })) }));
  const seenDescriptorShapes = new Map();
  for (const entry of descriptorDigests) {
    if (!seenDescriptorShapes.has(entry.digest)) seenDescriptorShapes.set(entry.digest, []);
    seenDescriptorShapes.get(entry.digest).push(entry.id);
  }
  for (const ids of seenDescriptorShapes.values()) {
    if (ids.length > 1) {
      errors.push(error('duplicate_descriptor_shape', 'descriptors', 'Variants must not duplicate descriptor identity/shape: ' + ids.join(', ')));
    }
  }
  let duplicateLayouts = [];
  if (Array.isArray(renderResults) && renderResults.length > 0) {
    duplicateLayouts = findDuplicateLayouts(renderResults);
    for (const duplicate of duplicateLayouts) {
      errors.push(error(
        'duplicate_layout_template',
        'layouts.' + duplicate.preset,
        'Variants must not share one rendered structural template in ' + duplicate.preset + ': ' + duplicate.moduleIds.join(', ')
      ));
    }
  }
  const styleContributions = WS17_VARIANT_IDS.map(id => ({
    id,
    ...((WS17_SOURCE_BY_ID[id]) ?? {}),
    style: getWs17StyleContribution(id)
  }));
  const seenStyleSources = new Set();
  for (const entry of styleContributions) {
    const style = describeWs17Descriptor(entry.id);
    if (!style) errors.push(error('style_descriptor_missing', entry.id, 'Variant must resolve a style descriptor', entry.id));
    if (!entry.style || typeof entry.style.strategy !== 'string' ||
      typeof entry.style.source !== 'string' || !Array.isArray(entry.style.markers)) {
      errors.push(error('style_contribution_missing', entry.id, 'Variant must resolve a style contribution descriptor', entry.id));
    } else {
      seenStyleSources.add(entry.style.source);
    }
  }
  const fixtureIds = Array.isArray(fixtureSet?.cases)
    ? fixtureSet.cases.map(entry => entry?.id).filter(id => typeof id === 'string')
    : [];
  const duplicateFixtureIds = fixtureIds.filter((id, index) => fixtureIds.indexOf(id) !== index);
  if (duplicateFixtureIds.length > 0) {
    errors.push(error('duplicate_fixture_id', 'fixtures', 'Duplicate fixture case ids: ' + new Set(duplicateFixtureIds).size));
  }
  return section(errors.length === 0, errors, {
    rendererCount: Object.keys(WS17_RENDERERS).length,
    rendererFunctionsUnique: findDuplicateRendererFunctions(WS17_RENDERERS).length === 0,
    rendererMissing: Object.freeze(rendererMissing),
    descriptorShapesUnique: [...seenDescriptorShapes.values()].every(ids => ids.length === 1),
    layoutsUnique: duplicateLayouts.length === 0,
    duplicateLayouts: Object.freeze(duplicateLayouts),
    styleContributionCount: styleContributions.length,
    styleContributionSources: Object.freeze([...seenStyleSources]),
    variantSources: Object.freeze(styleContributions.map(entry => Object.freeze({
      id: entry.id,
      library: entry.library,
      streamId: entry.streamId,
      styleStrategy: entry.style?.strategy ?? null
    })))
  });
}

function isolatedRenderingSection(fixtureSet) {
  const errors = [];
  const fixtureValidation = validateWs17ModuleFixtures(fixtureSet);
  const cases = fixtureValidation.ok ? fixtureValidation.cases : [];
  if (!fixtureValidation.ok) {
    errors.push(error('fixtures_invalid', 'fixtures', 'Isolated rendering requires a valid fixture set'));
  }
  const summaries = [];
  const internalResults = [];
  const documentsByVariantPreset = new Map();
  for (const fixtureCase of cases) {
    let result;
    try {
      result = renderIsolatedModule(fixtureCase);
    } catch (caught) {
      errors.push(error(
        typeof caught?.code === 'string' ? caught.code : 'isolated_render_failed',
        'cases.' + fixtureCase.id,
        caught instanceof Error ? caught.message : 'Isolated rendering failed',
        fixtureCase.moduleId
      ));
      continue;
    }
    let second;
    try {
      second = renderIsolatedModule(fixtureCase);
    } catch {
      second = null;
    }
    const deterministic = Boolean(second) && second.html === result.html && second.css === result.css &&
      second.instanceId === result.instanceId && second.rootId === result.rootId;
    if (!deterministic) {
      errors.push(error('nondeterministic_render', 'cases.' + fixtureCase.id, 'Repeated isolated rendering must be byte identical', fixtureCase.moduleId));
    }
    for (const [name, ok] of Object.entries(result.checks)) {
      if (!ok) {
        errors.push(error('isolated_check_failed', 'cases.' + fixtureCase.id + '.checks.' + name, 'Isolated rendering check failed: ' + name, fixtureCase.moduleId));
      }
    }
    const key = fixtureCase.moduleId + '|' + fixtureCase.preset;
    if (documentsByVariantPreset.has(key)) {
      errors.push(error('duplicate_fixture_case', 'cases.' + fixtureCase.id, 'Duplicate variant/preset fixture case', fixtureCase.moduleId));
    }
    documentsByVariantPreset.set(key, sha256Hex(result.html));
    internalResults.push({
      moduleId: fixtureCase.moduleId,
      preset: fixtureCase.preset,
      skeleton: result.skeleton
    });
    summaries.push(Object.freeze({
      caseId: fixtureCase.id,
      moduleId: fixtureCase.moduleId,
      preset: result.preset,
      colorMode: result.colorMode,
      density: result.density,
      rootId: result.rootId,
      instanceId: result.instanceId,
      tag: result.tag,
      classes: result.classes,
      deterministic,
      checks: result.checks,
      counts: result.counts,
      style: result.style,
      skeletonDigest: result.skeletonDigest,
      documentDigest: sha256Hex(result.html),
      cssDigest: sha256Hex(result.css)
    }));
  }
  for (const id of WS17_VARIANT_IDS) {
    const fieldnoteDigest = documentsByVariantPreset.get(id + '|fieldnote');
    const signalDigest = documentsByVariantPreset.get(id + '|signal');
    if (fieldnoteDigest && signalDigest && fieldnoteDigest === signalDigest) {
      errors.push(error('preset_render_not_distinct', 'cases.' + id, 'Fieldnote and signal isolated renders must differ', id));
    }
  }
  if (summaries.length !== WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length) {
    errors.push(error(
      'isolated_case_count_mismatch',
      'cases',
      'Expected ' + (WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length) + ' isolated renders, completed ' + summaries.length
    ));
  }
  return {
    section: section(errors.length === 0, errors, {
      caseCount: summaries.length,
      expectedCaseCount: WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length,
      variantCount: new Set(summaries.map(entry => entry.moduleId)).size,
      presets: Object.freeze([...new Set(summaries.map(entry => entry.preset))]),
      cases: Object.freeze(summaries)
    }),
    internalResults
  };
}

export function buildWs17ReconciliationReport(fixtureSet) {
  const registry = registrySection();
  const schemaFixtures = schemaFixturesSection(fixtureSet);
  const dependencies = dependenciesSection(fixtureSet);
  const versioning = versioningSection(fixtureSet);
  const ids = idsSection();
  const tokenContrast = tokenContrastSection();
  const isolated = isolatedRenderingSection(fixtureSet);
  const duplication = duplicationSection(fixtureSet, isolated.internalResults);
  const catalog = buildWs17Catalog();
  const sections = Object.freeze({
    registry,
    schemaFixtures,
    dependencies,
    versioning,
    ids,
    tokenContrast,
    duplication,
    isolatedRendering: isolated.section
  });
  const allErrors = [];
  for (const [name, value] of Object.entries(sections)) {
    for (const entry of value.errors) {
      allErrors.push(Object.freeze({ section: name, ...entry }));
    }
  }
  const ok = allErrors.length === 0 && catalog.comparison.matchesWs11Catalog &&
    catalog.variantCount === WS17_TOTAL_VARIANT_COUNT;
  const summary = Object.freeze({
    ok,
    variantCount: WS17_VARIANT_IDS.length,
    familyCount: WS17_FAMILY_IDS.length,
    foundationCount: WS17_FOUNDATION_IDS.length,
    newVariantCount: WS17_NEW_VARIANT_IDS.length,
    fixtureCaseCount: schemaFixtures.caseCount,
    isolatedRenderCount: isolated.section.caseCount,
    sectionCount: Object.keys(sections).length,
    failedSectionCount: Object.values(sections).filter(value => !value.ok).length,
    errorCount: allErrors.length,
    catalogDigest: catalog.catalogDigest,
    registryDigest: WS17_MODULE_REGISTRY.digest
  });
  const body = {
    schema: WS17_REPORT_SCHEMA,
    version: WS17_REPORT_VERSION,
    ok,
    notice: WS17_EXPORT_NOTICE,
    contract: Object.freeze({
      schema: WS17_CONTRACT.schema,
      version: WS17_CONTRACT.version,
      status: WS17_CONTRACT.status,
      requirement: WS17_CONTRACT.requirement
    }),
    dependencies: WS17_DEPENDENCIES,
    boundaries: WS17_CONTRACT.boundaries,
    catalog,
    sections,
    summary,
    errors: Object.freeze(allErrors)
  };
  const digest = sha256Hex(canonicalJson(body));
  return Object.freeze({
    ...body,
    digest
  });
}

export const reconcileWs17Registry = buildWs17ReconciliationReport;

export function validateWs17ReconciliationReport(report, { expectedDigest } = {}) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!isPlainObject(report)) {
    push('invalid_report', 'report', 'WS17 reconciliation report must be an object');
    return Object.freeze({ ok: false, errors: Object.freeze(errors), digest: null });
  }
  const allowedFields = [
    'schema', 'version', 'ok', 'notice', 'contract', 'dependencies',
    'boundaries', 'catalog', 'sections', 'summary', 'errors', 'digest'
  ];
  for (const key of Object.keys(report)) {
    if (!allowedFields.includes(key)) push('unknown_report_field', key, 'Unknown WS17 report field: ' + key);
  }
  if (report.schema !== WS17_REPORT_SCHEMA) push('invalid_report_schema', 'schema', 'Invalid WS17 report schema');
  if (report.version !== WS17_REPORT_VERSION) push('report_version_unsupported', 'version', 'Invalid WS17 report version');
  if (report.ok !== true) push('report_not_ok', 'ok', 'WS17 report must be ok');
  if (report.notice !== WS17_EXPORT_NOTICE) push('invalid_report_notice', 'notice', 'Report notice must stay truthful');
  if (!isPlainObject(report.sections)) {
    push('missing_sections', 'sections', 'Report must include all validation sections');
  } else {
    for (const name of ['registry', 'schemaFixtures', 'dependencies', 'versioning', 'ids', 'tokenContrast', 'duplication', 'isolatedRendering']) {
      const value = report.sections[name];
      if (!isPlainObject(value)) {
        push('missing_section', 'sections.' + name, 'Missing report section ' + name);
      } else if (value.ok !== true || (Array.isArray(value.errors) && value.errors.length > 0)) {
        push('section_not_ok', 'sections.' + name, 'Report section is not ok: ' + name);
      }
    }
  }
  if (!isPlainObject(report.summary) ||
    report.summary.variantCount !== WS17_TOTAL_VARIANT_COUNT ||
    report.summary.familyCount !== WS17_TOTAL_FAMILY_COUNT ||
    report.summary.foundationCount !== WS17_FOUNDATION_VARIANT_COUNT ||
    report.summary.newVariantCount !== WS17_NEW_VARIANT_COUNT ||
    report.summary.fixtureCaseCount !== WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length ||
    report.summary.isolatedRenderCount !== WS17_TOTAL_VARIANT_COUNT * WS17_PRESET_APPEARANCES.length) {
    push('summary_count_mismatch', 'summary', 'Report summary counts do not match the 35-variant / 18-family reconciliation');
  }
  if (!Array.isArray(report.errors) || report.errors.length !== 0) {
    push('report_errors_present', 'errors', 'A valid WS17 report must have no errors');
  }
  if (!isPlainObject(report.catalog) || typeof report.catalog.catalogDigest !== 'string') {
    push('missing_catalog', 'catalog', 'Report must include the deterministic catalog');
  } else {
    const freshCatalog = buildWs17Catalog();
    if (report.catalog.catalogDigest !== freshCatalog.catalogDigest) {
      push('catalog_digest_mismatch', 'catalog.catalogDigest', 'Report catalog digest does not match the reconciled catalog');
    }
  }
  const { digest, ...withoutDigest } = report;
  const computedDigest = sha256Hex(canonicalJson(withoutDigest));
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) {
    push('invalid_report_digest', 'digest', 'Report digest must be 64 lowercase hex characters');
  } else if (digest !== computedDigest) {
    push('report_digest_mismatch', 'digest', 'Report digest does not match the report content');
  }
  if (expectedDigest !== undefined && expectedDigest !== digest) {
    push('stale_report_digest', 'digest', 'Report digest does not match the expected digest');
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    digest: typeof digest === 'string' ? digest : null
  });
}

export function formatWs17Errors(errors) {
  if (!Array.isArray(errors)) return '';
  return errors.map(entry => {
    const prefix = entry.section ? entry.section + '.' : '';
    const moduleId = entry.moduleId ? ' [' + entry.moduleId + ']' : '';
    return prefix + entry.code + ' @ ' + entry.path + moduleId + ': ' + entry.message;
  }).join('\n');
}

export function describeWs17Registry() {
  const described = WS17_VARIANT_IDS.map(id => describeModuleDescriptor(WS17_MODULE_REGISTRY.get(id)));
  return Object.freeze({
    registry: describeRegistry(WS17_MODULE_REGISTRY),
    variantCount: described.length,
    familyCount: WS17_FAMILY_IDS.length,
    defaultRegistry: describeRegistry(DEFAULT_MODULE_REGISTRY),
    descriptors: Object.freeze(described.map(entry => Object.freeze({
      id: entry.id,
      family: entry.family,
      variant: entry.variant,
      kind: entry.kind,
      library: WS17_LIBRARY_BY_ID[entry.id],
      version: entry.version,
      contractVersion: entry.contractVersion,
      schemaVersion: entry.propSchema.version
    })))
  });
}
