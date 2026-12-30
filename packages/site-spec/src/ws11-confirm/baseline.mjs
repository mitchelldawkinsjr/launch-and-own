// WS11 accepted M2 baseline confirmation (hub #313).
//
// Reads the live M2 module exports and compares them with the reviewed
// accepted versions, then confirms the first 10 foundation variants, their
// descriptors, renderers, metadata and registry boundaries. Pure ESM: no Node
// built-ins, filesystem, network or callbacks.

import {
  canonicalJson,
  sha256Hex
} from '../../../../src/ws2-define/index.mjs';
import * as ws2 from '../../../../src/ws2-define/index.mjs';
import * as ws3 from '../../../../src/ws3-define/index.mjs';
import * as ws4 from '../../design-system/index.mjs';
import * as ws5 from '../ws5-implement/index.mjs';
import * as ws6 from '../ws6-implement/index.mjs';
import * as ws7 from '../ws7-implement/index.mjs';
import * as ws8 from '../ws8-implement/index.mjs';
import * as ws9 from '../ws9-compose/index.mjs';
import * as ws10 from '../ws10-independent/index.mjs';
import {
  WS11_BASELINE_SCHEMA,
  WS11_BASELINE_VERSION,
  WS11_FOUNDATION_EXPECTATIONS,
  WS11_FOUNDATION_VARIANT_IDS,
  WS11_M2_ACCEPTED_VERSIONS
} from './contract.mjs';
import {
  WS11_PLANNED_VARIANT_IDS,
  WS11_PLANNED_VARIANTS
} from './variants.mjs';

const cloneList = value => (Array.isArray(value) || value instanceof Set ? [...value] : value);

function summarizeDescriptor(descriptor) {
  const described = ws5.describeModuleDescriptor(descriptor);
  return {
    schema: described.schema,
    descriptorVersion: described.descriptorVersion,
    id: described.id,
    family: described.family,
    variant: described.variant,
    kind: described.kind,
    label: described.label,
    description: described.description,
    version: described.version,
    contractVersion: described.contractVersion,
    propSchema: described.propSchema,
    bindings: [...described.bindings],
    presetSupport: [...described.presetSupport],
    defaultPage: described.defaultPage,
    order: described.order,
    shellSlot: described.shellSlot,
    requires: {
      contentFields: [...(described.requires?.contentFields ?? [])],
      attachment: described.requires?.attachment ?? null,
      assets: described.requires?.assets ?? 'none'
    }
  };
}

function descriptorMap(registry, ids) {
  const out = {};
  for (const id of ids) {
    const descriptor = registry.get(id);
    out[id] = descriptor ? summarizeDescriptor(descriptor) : null;
  }
  return out;
}

export function snapshotM2Baseline() {
  const ws7Descriptors = descriptorMap(ws7.WS7_MODULE_REGISTRY, ws7.WS7_VARIANT_IDS);
  const ws8Descriptors = descriptorMap(ws8.WS8_MODULE_REGISTRY, ws8.WS8_MODULE_IDS);
  const ws7Catalog = ws7.buildVariantCatalog();
  return {
    ws2: {
      contractVersion: ws2.CONTRACT_VERSION,
      status: ws2.STATUS,
      presetIds: cloneList(ws2.PRESET_IDS),
      colorModes: cloneList(ws2.COLOR_MODES),
      densityModes: cloneList(ws2.DENSITY_MODES),
      tokenCount: ws2.TOKEN_NAMES.length,
      familyCount: ws2.MODULE_FAMILIES.length,
      variantCount: ws2.MODULE_VARIANTS.length,
      moduleIds: cloneList(ws2.MODULE_IDS),
      currentSpecVersion: ws2.CURRENT_SITE_SPEC_VERSION,
      legacySpecVersion: ws2.LEGACY_SITE_SPEC_VERSION,
      routeIds: ws2.ROUTES.map(route => route.id),
      assetRulesEnabled: ws2.ASSET_RULES.enabled,
      assetRulesStatus: ws2.ASSET_RULES.status
    },
    ws3: {
      contractVersion: ws3.CONTRACT_VERSION,
      assetContractVersion: ws3.ASSET_CONTRACT_VERSION,
      assetPipelineEnabled: ws3.ASSET_RIGHTS_CONTRACT.pipeline.enabled,
      allowedHtmlTagCount: ws3.ALLOWED_HTML_TAGS.length,
      allowedClassCount: ws3.ALLOWED_CLASSES.length,
      allowedTags: cloneList(ws3.ALLOWED_HTML_TAGS),
      allowedClasses: cloneList(ws3.ALLOWED_CLASSES),
      typedPropsModuleCount: ws3.MODULE_PROP_SCHEMA_IDS.length
    },
    ws4: {
      designSystemVersion: ws4.DESIGN_SYSTEM_VERSION,
      designSystemSchema: ws4.DESIGN_SYSTEM_SCHEMA,
      tokenCount: ws4.DESIGN_TOKEN_NAMES.length,
      presetIds: Object.keys(ws4.APPEARANCE_PRESETS),
      brandingFields: cloneList(ws4.BRANDING_FIELDS)
    },
    ws5: {
      validatorVersion: ws5.VALIDATOR_VERSION,
      contractVersion: ws5.CONTRACT_VERSION,
      schemaVersion: ws5.SCHEMA_VERSION,
      registryVersion: ws5.REGISTRY_VERSION,
      moduleVersion: ws5.MODULE_VERSION,
      typedSchemaVersion: ws5.TYPED_SCHEMA_VERSION,
      fieldTypeIds: cloneList(ws5.FIELD_TYPE_IDS),
      defaultRegistryId: ws5.DEFAULT_MODULE_REGISTRY.id,
      defaultRegistryModuleCount: ws5.DEFAULT_MODULE_REGISTRY.modules.length,
      defaultRegistryModuleIds: cloneList(ws5.DEFAULT_MODULE_REGISTRY.moduleIds),
      defaultRegistryDigest: ws5.DEFAULT_MODULE_REGISTRY.digest,
      builtInModuleCount: ws5.BUILT_IN_MODULES.length,
      supportedSpecVersions: Object.keys(ws5.SUPPORTED_SPEC_VERSIONS).map(Number)
    },
    ws6: {
      ws6Version: ws6.WS6_VERSION,
      compositionVersion: ws6.COMPOSITION_VERSION,
      localResponsiveAssetsVersion: ws6.LOCAL_RESPONSIVE_ASSETS_VERSION,
      cliVersion: ws6.CLI_VERSION,
      cliCommands: cloneList(ws6.CLI_COMMANDS),
      assetPipeline: ws6.WS6_DEPENDENCIES.assetPipeline
    },
    ws7: {
      schema: ws7.WS7_SCHEMA,
      version: ws7.WS7_VERSION,
      variantIds: cloneList(ws7.WS7_VARIANT_IDS),
      registryId: ws7.WS7_MODULE_REGISTRY.id,
      registryModuleIds: cloneList(ws7.WS7_MODULE_REGISTRY.moduleIds),
      rendererIds: cloneList(ws7.WS7_RENDERER_IDS),
      catalogVariantIds: cloneList(ws7Catalog.variantIds),
      fixtureSchema: ws7.WS7_FIXTURE_SCHEMA
    },
    ws8: {
      schema: ws8.WS8_SCHEMA,
      version: ws8.WS8_VERSION,
      moduleIds: cloneList(ws8.WS8_MODULE_IDS),
      registryId: ws8.WS8_MODULE_REGISTRY.id,
      registryModuleIds: cloneList(ws8.WS8_MODULE_REGISTRY.moduleIds),
      registryModuleCount: ws8.WS8_MODULE_REGISTRY.modules.length,
      defaultRegistryModuleCount: ws5.DEFAULT_MODULE_REGISTRY.modules.length,
      rendererIds: cloneList(ws8.WS8_RENDERER_IDS),
      fixtureSchema: ws8.WS8_CONTRACT.fixtures.moduleFixtureSchema
    },
    ws9: {
      schema: ws9.WS9_SCHEMA,
      version: ws9.WS9_VERSION,
      supportedModuleIds: cloneList(ws9.WS9_SUPPORTED_MODULE_IDS),
      viewportWidths: ws9.WS9_VIEWPORTS.map(viewport => viewport.width),
      proofPolicy: {
        originalProofSites: cloneList(ws9.WS9_PROOF_POLICY.originalProofSites),
        omittedInProofs: cloneList(ws9.WS9_PROOF_POLICY.omittedInProofs),
        noFabricatedTestimonials: ws9.WS9_PROOF_POLICY.noFabricatedTestimonials,
        safeContactFallback: ws9.WS9_PROOF_POLICY.safeContactFallback
      }
    },
    ws10: {
      schema: ws10.WS10_SCHEMA,
      version: ws10.WS10_VERSION,
      reviewAreas: cloneList(ws10.WS10_REVIEW_AREAS),
      requiredCheckIds: cloneList(ws10.WS10_REQUIRED_CHECK_IDS),
      checkCommandCount: ws10.WS10_REQUIRED_CHECK_COMMANDS.length,
      optionalCheckIds: ws10.WS10_REQUIRED_CHECK_COMMANDS.filter(entry => !entry.required).map(entry => entry.id),
      ownerDecisions: cloneList(ws10.WS10_OWNER_ACCEPTANCE_CONTRACT.decisions)
    },
    descriptors: {
      ws7: ws7Descriptors,
      ws8: ws8Descriptors
    }
  };
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function flattenObject(value, prefix, out) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of Object.keys(value)) {
      flattenObject(value[key], prefix ? prefix + '.' + key : key, out);
    }
    return out;
  }
  out[prefix] = value;
  return out;
}

function expectedChecksFor(namespace, expected, observed) {
  const checks = [];
  for (const [key, expectedValue] of Object.entries(expected)) {
    const actual = observed?.[key];
    checks.push({
      id: namespace + '.' + key,
      ok: sameJson(actual, expectedValue),
      expected: expectedValue,
      actual: actual === undefined ? null : actual
    });
  }
  return checks;
}

function validateFoundationDescriptor(expectation, descriptor) {
  const checks = [];
  const push = (id, ok, detail) => checks.push({ id, ok, detail });
  if (!descriptor) {
    push(expectation.id + '.present', false, 'Descriptor missing from ' + expectation.library + ' registry');
    return checks;
  }
  push(expectation.id + '.identity', descriptor.id === expectation.id &&
    descriptor.family === expectation.family && descriptor.variant === expectation.id.split('.')[1] &&
    descriptor.kind === expectation.kind, 'Descriptor identity/family/kind matches foundation expectation');
  push(expectation.id + '.slotOrder', descriptor.shellSlot === expectation.shellSlot &&
    descriptor.order === expectation.order, 'Descriptor shellSlot/order matches foundation expectation');
  push(expectation.id + '.versions', descriptor.schema === 'launch-and-own/module-descriptor' &&
    descriptor.descriptorVersion === 1 && descriptor.version === 1 &&
    descriptor.contractVersion === 1 && descriptor.propSchema?.version === 1, 'Descriptor schema/version metadata matches v1');
  push(expectation.id + '.presets', sameJson(descriptor.presetSupport, ['fieldnote', 'signal']), 'Descriptor supports both presets');
  push(expectation.id + '.bindings', Array.isArray(descriptor.bindings) && descriptor.bindings.length > 0, 'Descriptor has non-empty bindings');
  push(expectation.id + '.assets', descriptor.requires?.assets === 'none', 'Descriptor does not require assets while asset pipeline is disabled');
  push(expectation.id + '.schemaFields', descriptor.propSchema?.schema === 'launch-and-own/typed-schema' &&
    Array.isArray(descriptor.propSchema?.fieldNames), 'Descriptor exposes compiled typed schema fields');
  return checks;
}

export function evaluateM2Baseline(snapshot) {
  const observed = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const checks = [];
  const versionChecks = [];
  for (const [namespace, expected] of Object.entries(WS11_M2_ACCEPTED_VERSIONS)) {
    const observedNs = observed[namespace] ?? (namespace === 'ws4-design-system' ? observed.ws4 : observed[namespace.split('-')[0]]);
    versionChecks.push(...expectedChecksFor(namespace, expected, observedNs));
  }
  for (const check of versionChecks) checks.push({ section: 'versions', ...check });

  const variantChecks = [];
  const pushVariant = (id, ok, detail) => variantChecks.push({ id, ok, detail });
  const foundation = [];
  for (const expectation of WS11_FOUNDATION_EXPECTATIONS) {
    const descriptor = expectation.library === 'ws7-implement'
      ? observed.descriptors?.ws7?.[expectation.id]
      : observed.descriptors?.ws8?.[expectation.id];
    const descriptorChecks = validateFoundationDescriptor(expectation, descriptor);
    variantChecks.push(...descriptorChecks.map(check => ({
      id: 'variant.' + check.id,
      ok: check.ok,
      detail: check.detail
    })));
    const rendererIds = expectation.library === 'ws7-implement'
      ? observed.ws7?.rendererIds
      : observed.ws8?.rendererIds;
    const hasRenderer = Array.isArray(rendererIds) && rendererIds.includes(expectation.id);
    pushVariant('variant.' + expectation.id + '.renderer', hasRenderer, 'Renderer function registered for foundation variant');
    if (descriptor) {
      foundation.push({
        id: expectation.id,
        family: expectation.family,
        variant: expectation.id.split('.')[1],
        kind: expectation.kind,
        shellSlot: expectation.shellSlot,
        order: expectation.order,
        label: descriptor.label ?? expectation.id,
        library: expectation.library,
        bindings: descriptor.bindings,
        presetSupport: descriptor.presetSupport,
        requires: descriptor.requires
      });
    }
  }
  const ws7Ids = observed.ws7?.variantIds;
  const ws8Ids = observed.ws8?.moduleIds;
  pushVariant('variants.foundation-list',
    Array.isArray(ws7Ids) && Array.isArray(ws8Ids) &&
    sameJson([...ws7Ids, ...ws8Ids], WS11_FOUNDATION_VARIANT_IDS) &&
    new Set([...ws7Ids, ...ws8Ids]).size === WS11_FOUNDATION_VARIANT_IDS.length,
    'WS7 + WS8 registries expose exactly the 10 unique foundation variants');
  pushVariant('variants.ws7-registry',
    Array.isArray(observed.ws7?.registryModuleIds) &&
    sameJson(observed.ws7.registryModuleIds, WS11_FOUNDATION_EXPECTATIONS
      .filter(entry => entry.library === 'ws7-implement')
      .map(entry => entry.id)),
    'WS7 registry contains exactly its five foundation variants');
  pushVariant('variants.ws8-registry',
    Array.isArray(observed.ws8?.registryModuleIds) &&
    observed.ws8.registryModuleIds.length === 19 &&
    WS11_FOUNDATION_EXPECTATIONS
      .filter(entry => entry.library === 'ws8-implement')
      .every(entry => observed.ws8.registryModuleIds.includes(entry.id)),
    'WS8 registry extends the frozen 14 built-ins with its five foundation variants');
  pushVariant('variants.default-registry-frozen',
    Array.isArray(observed.ws5?.defaultRegistryModuleIds) &&
    observed.ws5.defaultRegistryModuleIds.length === 14 &&
    !WS11_PLANNED_VARIANT_IDS.some(id => observed.ws5.defaultRegistryModuleIds.includes(id)),
    'Frozen default registry stays at 14 built-ins and contains no M3 planned variant');
  pushVariant('variants.ws9-shared-components',
    Array.isArray(observed.ws9?.supportedModuleIds) &&
    sameJson(observed.ws9.supportedModuleIds, WS11_FOUNDATION_VARIANT_IDS),
    'WS9 proof sites reuse the same 10 foundation variants');
  for (const expectation of WS11_FOUNDATION_EXPECTATIONS) {
    const descriptor = expectation.library === 'ws7-implement'
      ? observed.descriptors?.ws7?.[expectation.id]
      : observed.descriptors?.ws8?.[expectation.id];
    if (!descriptor) pushVariant('variant.' + expectation.id + '.row', false, 'Foundation variant row unavailable');
  }
  for (const check of variantChecks) checks.push({ section: 'variants', ...check });

  const sections = {
    versions: {
      ok: versionChecks.every(check => check.ok),
      checkCount: versionChecks.length,
      failed: versionChecks.filter(check => !check.ok).length,
      checks: versionChecks
    },
    variants: {
      ok: variantChecks.every(check => check.ok),
      checkCount: variantChecks.length,
      failed: variantChecks.filter(check => !check.ok).length,
      checkCountFoundation: WS11_FOUNDATION_VARIANT_IDS.length,
      foundationVariantCount: foundation.length,
      checks: variantChecks
    }
  };
  const errors = checks.filter(check => !check.ok).map(check => ({
    code: 'baseline_check_failed',
    path: check.id,
    message: check.detail ?? 'Accepted M2 baseline check failed'
  }));
  const ok = sections.versions.ok && sections.variants.ok && foundation.length === WS11_FOUNDATION_VARIANT_IDS.length;
  return Object.freeze({
    schema: WS11_BASELINE_SCHEMA,
    version: WS11_BASELINE_VERSION,
    ok,
    status: ok ? 'baseline-confirmed' : 'refused',
    acceptedVersions: WS11_M2_ACCEPTED_VERSIONS,
    foundationVariants: Object.freeze(foundation),
    plannedVariantCount: WS11_PLANNED_VARIANTS.length,
    sections: Object.freeze(sections),
    errors: Object.freeze(errors),
    summary: Object.freeze({
      versionChecks: versionChecks.length,
      variantChecks: variantChecks.length,
      failed: errors.length,
      foundationVariants: foundation.length,
      plannedVariants: WS11_PLANNED_VARIANTS.length,
      plannedFamilies: 8,
      totalFamilies: 18
    })
  });
}

export function buildM2BaselineReport({ snapshot = snapshotM2Baseline() } = {}) {
  const report = evaluateM2Baseline(snapshot);
  return report;
}

export function computeBaselineDigest(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw new TypeError('Baseline digest requires a baseline report object');
  }
  return sha256Hex(canonicalJson(report));
}

export function baselineFlattenedChecks(report) {
  const checks = [];
  for (const sectionName of ['versions', 'variants']) {
    const section = report?.sections?.[sectionName];
    if (!Array.isArray(section?.checks)) continue;
    for (const check of section.checks) checks.push({ section: sectionName, ...check });
  }
  return Object.freeze(checks);
}
