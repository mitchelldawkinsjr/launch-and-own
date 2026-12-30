// WS3-DEFINE design manifest, versions and dependency contract (hub #313,
// work thread #318).
//
// The manifest is code-defined and closed: it names the 14 reviewed module
// variants, their versions, preset support and dependencies on the WS2 token/
// module/route contract and the WS3 prop/render/safety contract. It never names
// a provider, endpoint, operation, credential or arbitrary dependency. Pure
// data/validators only: no Node built-ins, no network.

import {
  PRESETS,
  PRESET_IDS,
  MODULE_IDS,
  MODULE_VARIANT_INDEX,
  ROUTES,
  ASSET_RULES,
  PROVENANCE_CONTRACT,
  RENDERER_VERSION,
  validateSiteSpecV2,
  sha256Hex,
  canonicalJson
} from '../ws2-define/index.mjs';
import { CONTRACT_VERSION } from './contract.mjs';
import { MODULE_PROP_SCHEMAS, validateSpecTypedProps } from './props.mjs';
import { validateContactFormAttachment } from './safety.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

export const DESIGN_MANIFEST_SCHEMA = 'launch-and-own/design-manifest';
export const DESIGN_MANIFEST_VERSION = 1;
export const MODULE_MANIFEST_VERSION = 1;
export const DESIGN_RENDERER_ID = 'launch-and-own/design-renderer';
export const DESIGN_RENDERER_VERSION = RENDERER_VERSION;

const MODULE_MANIFEST_KEYS = Object.freeze([
  'id', 'family', 'kind', 'variant', 'version', 'contractVersion',
  'presetSupport', 'bindings', 'propSchema', 'requires'
]);
const REQUIRES_KEYS = Object.freeze([
  'specVersion', 'contractVersion', 'renderer', 'tokens',
  'shell', 'contentFields', 'attachment', 'assets'
]);

function buildModuleManifest(moduleId) {
  const variant = MODULE_VARIANT_INDEX[moduleId];
  const schema = MODULE_PROP_SCHEMAS[moduleId];
  return Object.freeze({
    id: variant.id,
    family: variant.family,
    kind: variant.kind,
    variant: variant.variant,
    version: MODULE_MANIFEST_VERSION,
    contractVersion: CONTRACT_VERSION,
    presetSupport: Object.freeze(PRESET_IDS.filter(preset => PRESETS[preset].supportedModuleIds.includes(moduleId))),
    bindings: variant.bindings,
    propSchema: Object.freeze({ id: schema.moduleId, version: schema.version }),
    requires: Object.freeze({
      specVersion: 2,
      contractVersion: CONTRACT_VERSION,
      renderer: Object.freeze({ id: DESIGN_RENDERER_ID, version: DESIGN_RENDERER_VERSION }),
      tokens: 'ws2-semantic-tokens@1',
      shell: variant.kind === 'content' ? Object.freeze(['header', 'footer']) : Object.freeze([]),
      contentFields: variant.requiresContent,
      attachment: moduleId === 'contact.form' ? 'contactForm' : null,
      assets: 'none'
    })
  });
}

export const MODULE_MANIFESTS = Object.freeze(MODULE_IDS.map(buildModuleManifest));
export const MODULE_MANIFEST_INDEX = Object.freeze(
  Object.fromEntries(MODULE_MANIFESTS.map(entry => [entry.id, entry]))
);

export const DESIGN_DEPENDENCIES = Object.freeze({
  requires: Object.freeze([
    'ws2-define@1',
    'site-spec@2',
    'ws3-define@' + CONTRACT_VERSION
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  buildStep: 'none',
  nodeBuiltins: false,
  domGlobals: false,
  networkFetch: false,
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)',
  assetPipeline: ASSET_RULES.status,
  provenance: Object.freeze({
    schema: PROVENANCE_CONTRACT.schema,
    version: PROVENANCE_CONTRACT.version,
    renderer: DESIGN_RENDERER_ID,
    rendererVersion: DESIGN_RENDERER_VERSION
  }),
  publicationBoundary:
    'Future publication reuses pipeline/provision-site.mjs + pipeline/verify-site.mjs; no second publishing/preview stack.'
});

export const DESIGN_MANIFEST = Object.freeze({
  schema: DESIGN_MANIFEST_SCHEMA,
  version: DESIGN_MANIFEST_VERSION,
  specVersion: 2,
  contract: Object.freeze({ name: 'ws3-define', version: CONTRACT_VERSION }),
  renderer: Object.freeze({ id: DESIGN_RENDERER_ID, version: DESIGN_RENDERER_VERSION }),
  dependencies: DESIGN_DEPENDENCIES,
  presets: Object.freeze(PRESET_IDS.map(id => Object.freeze({
    id,
    supportedModuleIds: PRESETS[id].supportedModuleIds,
    defaultModules: PRESETS[id].defaultModules
  }))),
  modules: MODULE_MANIFESTS,
  routes: Object.freeze(ROUTES.map(route => Object.freeze({
    id: route.id,
    page: route.page,
    urlPath: route.urlPath,
    urlAliases: route.urlAliases,
    filePath: route.filePath
  }))),
  assets: Object.freeze({
    enabled: ASSET_RULES.enabled,
    status: ASSET_RULES.status,
    rightsStatusOwner: ASSET_RULES.rightsStatusOwner
  })
});

export function buildDesignManifest() {
  return DESIGN_MANIFEST;
}

export function designManifestDigest(manifest = DESIGN_MANIFEST) {
  return sha256Hex(canonicalJson(manifest));
}

export function validateDesignManifest(manifest = DESIGN_MANIFEST) {
  const errors = [];
  const push = (code, path, message) => errors.push(error(code, path, message));
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_manifest', '', 'Design manifest must be an object')]) });
  }
  const allowedTop = [
    'schema', 'version', 'specVersion', 'contract', 'renderer',
    'dependencies', 'presets', 'modules', 'routes', 'assets'
  ];
  for (const key of Object.keys(manifest)) {
    if (!allowedTop.includes(key)) push('unknown_manifest_field', key, 'Unknown design manifest field: ' + key);
  }
  if (manifest.schema !== DESIGN_MANIFEST_SCHEMA) push('invalid_manifest_schema', 'schema', 'Invalid manifest schema');
  if (manifest.version !== DESIGN_MANIFEST_VERSION) push('manifest_version_unsupported', 'version', 'Unsupported manifest version');
  if (manifest.specVersion !== 2) push('spec_version_unsupported', 'specVersion', 'Manifest supports only site spec version 2');
  if (!manifest.contract || manifest.contract.name !== 'ws3-define' || manifest.contract.version !== CONTRACT_VERSION) {
    push('invalid_contract_dependency', 'contract', 'Manifest must bind contract ws3-define@' + CONTRACT_VERSION);
  }
  if (!manifest.renderer || manifest.renderer.id !== DESIGN_RENDERER_ID || manifest.renderer.version !== DESIGN_RENDERER_VERSION) {
    push('invalid_renderer_dependency', 'renderer', 'Manifest must bind renderer ' + DESIGN_RENDERER_ID + '@' + DESIGN_RENDERER_VERSION);
  }
  const dependencies = manifest.dependencies;
  if (!dependencies || typeof dependencies !== 'object' || Array.isArray(dependencies)) {
    push('invalid_dependencies', 'dependencies', 'Manifest dependencies must be an object');
  } else {
    if (!Array.isArray(dependencies.requires)) push('invalid_dependencies', 'dependencies.requires', 'Dependencies requires must be an array');
    else {
      for (const required of ['ws2-define@1', 'site-spec@2', 'ws3-define@' + CONTRACT_VERSION]) {
        if (!dependencies.requires.includes(required)) push('missing_dependency', 'dependencies.requires', 'Missing required dependency ' + required);
      }
      for (const entry of dependencies.requires) {
        if (!['ws2-define@1', 'site-spec@2', 'ws3-define@' + CONTRACT_VERSION].includes(entry)) {
          push('unknown_dependency', 'dependencies.requires', 'Unknown dependency: ' + String(entry));
        }
      }
      if (new Set(dependencies.requires).size !== dependencies.requires.length) {
        push('duplicate_dependency', 'dependencies.requires', 'Duplicate dependency entry');
      }
    }
    if (!Array.isArray(dependencies.externalRuntimeDependencies) || dependencies.externalRuntimeDependencies.length !== 0) {
      push('external_dependency_forbidden', 'dependencies.externalRuntimeDependencies', 'No external runtime dependencies are allowed');
    }
    if (dependencies.buildStep !== 'none') push('build_step_forbidden', 'dependencies.buildStep', 'No build step is allowed');
    if (dependencies.nodeBuiltins !== false || dependencies.domGlobals !== false || dependencies.networkFetch !== false) {
      push('runtime_boundary_forbidden', 'dependencies', 'Pure contract may not use node builtins, DOM globals or network fetch');
    }
    if (dependencies.assetPipeline !== ASSET_RULES.status) {
      push('asset_pipeline_status_mismatch', 'dependencies.assetPipeline', 'Asset pipeline must stay disabled pending contract');
    }
    const provenance = dependencies.provenance;
    if (!provenance || provenance.schema !== PROVENANCE_CONTRACT.schema || provenance.version !== PROVENANCE_CONTRACT.version ||
      provenance.renderer !== DESIGN_RENDERER_ID || provenance.rendererVersion !== DESIGN_RENDERER_VERSION) {
      push('invalid_provenance_dependency', 'dependencies.provenance', 'Provenance dependency must match WS2 contract');
    }
  }

  if (!Array.isArray(manifest.presets) || manifest.presets.length !== PRESET_IDS.length) {
    push('invalid_presets', 'presets', 'Manifest must list both presets');
  } else {
    manifest.presets.forEach((entry, index) => {
      const path = 'presets[' + index + ']';
      if (!entry || !PRESET_IDS.includes(entry.id)) {
        push('unknown_preset', path, 'Unknown manifest preset');
        return;
      }
      const source = PRESETS[entry.id];
      if (!Array.isArray(entry.supportedModuleIds) || entry.supportedModuleIds.join('|') !== source.supportedModuleIds.join('|')) {
        push('preset_support_mismatch', path + '.supportedModuleIds', 'Preset support must match WS2 PRESETS');
      }
      if (!Array.isArray(entry.defaultModules) || entry.defaultModules.join('|') !== source.defaultModules.join('|')) {
        push('preset_defaults_mismatch', path + '.defaultModules', 'Preset defaults must match WS2 PRESETS');
      }
    });
    if (new Set(manifest.presets.map(entry => entry?.id)).size !== PRESET_IDS.length) {
      push('duplicate_preset', 'presets', 'Manifest presets must be unique');
    }
  }

  if (!Array.isArray(manifest.modules)) {
    push('invalid_modules', 'modules', 'Manifest modules must be an array');
  } else {
    if (manifest.modules.length !== MODULE_IDS.length) {
      push('module_count_mismatch', 'modules', 'Manifest must contain exactly ' + MODULE_IDS.length + ' module variants');
    }
    const seen = new Set();
    manifest.modules.forEach((entry, index) => {
      const path = 'modules[' + index + ']';
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        push('invalid_module_manifest', path, 'Module manifest entry must be an object');
        return;
      }
      for (const key of Object.keys(entry)) {
        if (!MODULE_MANIFEST_KEYS.includes(key)) push('unknown_module_manifest_field', path + '.' + key, 'Unknown module manifest field: ' + key);
      }
      const variant = MODULE_VARIANT_INDEX[entry.id];
      if (!variant) {
        push('unknown_module_id', path + '.id', 'Unknown module manifest id: ' + String(entry.id));
        return;
      }
      if (seen.has(entry.id)) push('duplicate_module_id', path + '.id', 'Duplicate module manifest: ' + entry.id);
      seen.add(entry.id);
      if (entry.family !== variant.family || entry.kind !== variant.kind || entry.variant !== variant.variant) {
        push('module_identity_mismatch', path, 'Module family/kind/variant must match WS2 catalog');
      }
      if (entry.version !== MODULE_MANIFEST_VERSION) push('module_version_unsupported', path + '.version', 'Unsupported module manifest version');
      if (entry.contractVersion !== CONTRACT_VERSION) push('module_contract_version_unsupported', path + '.contractVersion', 'Unsupported module contract version');
      const expectedPresetSupport = PRESET_IDS.filter(preset => PRESETS[preset].supportedModuleIds.includes(entry.id));
      if (!Array.isArray(entry.presetSupport) || entry.presetSupport.join('|') !== expectedPresetSupport.join('|')) {
        push('module_preset_support_mismatch', path + '.presetSupport', 'Module preset support must match WS2 PRESETS');
      }
      if (!Array.isArray(entry.bindings) || entry.bindings.join('|') !== variant.bindings.join('|')) {
        push('module_bindings_mismatch', path + '.bindings', 'Module bindings must match WS2 catalog');
      }
      const schema = MODULE_PROP_SCHEMAS[entry.id];
      if (!entry.propSchema || entry.propSchema.id !== schema.moduleId || entry.propSchema.version !== schema.version) {
        push('module_prop_schema_mismatch', path + '.propSchema', 'Module prop schema dependency must match WS3 schema');
      }
      const requires = entry.requires;
      if (!requires || typeof requires !== 'object' || Array.isArray(requires)) {
        push('invalid_module_requires', path + '.requires', 'Module requires must be an object');
        return;
      }
      for (const key of Object.keys(requires)) {
        if (!REQUIRES_KEYS.includes(key)) push('unknown_module_dependency_field', path + '.requires.' + key, 'Unknown module dependency field: ' + key);
      }
      if (requires.specVersion !== 2) push('spec_version_unsupported', path + '.requires.specVersion', 'Module requires site spec version 2');
      if (requires.contractVersion !== CONTRACT_VERSION) push('module_contract_version_unsupported', path + '.requires.contractVersion', 'Module requires current contract version');
      if (!requires.renderer || requires.renderer.id !== DESIGN_RENDERER_ID || requires.renderer.version !== DESIGN_RENDERER_VERSION) {
        push('module_renderer_dependency_mismatch', path + '.requires.renderer', 'Module must require current renderer');
      }
      if (requires.tokens !== 'ws2-semantic-tokens@1') push('module_token_dependency_mismatch', path + '.requires.tokens', 'Module must require WS2 semantic tokens');
      const expectedShell = variant.kind === 'content' ? ['header', 'footer'] : [];
      if (!Array.isArray(requires.shell) || requires.shell.join('|') !== expectedShell.join('|')) {
        push('module_shell_dependency_mismatch', path + '.requires.shell', 'Content modules require header and footer shell');
      }
      if (!Array.isArray(requires.contentFields) || requires.contentFields.join('|') !== variant.requiresContent.join('|')) {
        push('module_content_dependency_mismatch', path + '.requires.contentFields', 'Module content dependency must match WS2 catalog');
      }
      const expectedAttachment = entry.id === 'contact.form' ? 'contactForm' : null;
      if (requires.attachment !== expectedAttachment) {
        push('module_attachment_dependency_mismatch', path + '.requires.attachment', 'Module attachment dependency must match contract');
      }
      if (requires.assets !== 'none') push('module_asset_dependency_forbidden', path + '.requires.assets', 'Modules require no assets in M0/M1');
    });
    for (const id of MODULE_IDS) {
      if (!seen.has(id)) push('missing_module_manifest', 'modules', 'Missing module manifest: ' + id);
    }
  }

  if (!Array.isArray(manifest.routes)) {
    push('invalid_routes', 'routes', 'Manifest routes must be an array');
  } else {
    const expected = ROUTES.map(route => [route.id, route.page, route.urlPath, route.filePath]);
    const actual = manifest.routes.map(route => route ? [route.id, route.page, route.urlPath, route.filePath] : []);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      push('route_table_mismatch', 'routes', 'Manifest route table must match WS2 ROUTES allowlist');
    }
    for (const route of manifest.routes) {
      if (!route || JSON.stringify(route.urlAliases) !== JSON.stringify(ROUTES.find(entry => entry.id === route.id)?.urlAliases)) {
        push('route_alias_mismatch', 'routes', 'Manifest route aliases must match WS2 ROUTES allowlist');
        break;
      }
    }
  }
  if (!manifest.assets || manifest.assets.enabled !== ASSET_RULES.enabled || manifest.assets.status !== ASSET_RULES.status) {
    push('asset_pipeline_status_mismatch', 'assets', 'Manifest assets must stay disabled pending contract');
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function checkSpecDependencies(spec, { contactForm, path = 'spec' } = {}) {
  const errors = [];
  const push = (code, fieldPath, message) => errors.push(error(code, fieldPath, message));
  const manifestValidation = validateDesignManifest(DESIGN_MANIFEST);
  if (!manifestValidation.ok) return Object.freeze({ ok: false, errors: manifestValidation.errors });
  const specValidation = validateSiteSpecV2(spec);
  if (!specValidation.ok) {
    for (const entry of specValidation.errors) errors.push(error(entry.code, path + (entry.path ? '.' + entry.path : ''), entry.message));
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  const typed = validateSpecTypedProps(spec, { contactForm, path });
  if (!typed.ok) {
    for (const entry of typed.errors) {
      if (!errors.some(existing => existing.code === entry.code && existing.path === entry.path)) errors.push(entry);
    }
    return Object.freeze({ ok: false, errors: Object.freeze(errors) });
  }
  if (Object.hasOwn(spec, 'assets')) push('assets_not_supported', path + '.assets', 'M0/M1 site specs cannot declare assets');

  const families = new Set(spec.modules.map(entry => MODULE_VARIANT_INDEX[entry.id].family));
  let contactFormChecked = false;
  spec.modules.forEach((entry, index) => {
    const manifestEntry = MODULE_MANIFEST_INDEX[entry.id];
    const modulePath = path + '.modules[' + index + ']';
    if (!manifestEntry) {
      push('module_not_in_manifest', modulePath, 'Module is missing from the design manifest: ' + entry.id);
      return;
    }
    if (manifestEntry.version !== MODULE_MANIFEST_VERSION) {
      push('module_version_unsupported', modulePath, 'Unsupported module version for ' + entry.id);
    }
    if (manifestEntry.requires.specVersion !== 2) {
      push('spec_version_unsupported', modulePath, 'Module does not support site spec version 2');
    }
    if (!manifestEntry.presetSupport.includes(spec.preset)) {
      push('module_not_supported_by_preset', modulePath, 'Preset ' + spec.preset + ' does not support ' + entry.id);
    }
    if (manifestEntry.requires.renderer.id !== DESIGN_MANIFEST.renderer.id ||
      manifestEntry.requires.renderer.version !== DESIGN_MANIFEST.renderer.version) {
      push('invalid_renderer_dependency', modulePath, 'Module renderer dependency mismatch');
    }
    for (const shellFamily of manifestEntry.requires.shell) {
      if (!families.has(shellFamily)) {
        push('missing_shell_dependency', modulePath, 'Module ' + entry.id + ' requires a ' + shellFamily + ' shell module');
      }
    }
    for (const contentField of manifestEntry.requires.contentFields) {
      if (contentField === 'services' && (!Array.isArray(spec.services) || spec.services.length === 0)) {
        push('missing_content_dependency', modulePath, 'Module ' + entry.id + ' requires at least one service');
      }
    }
    if (manifestEntry.requires.attachment === 'contactForm') {
      if (!contactFormChecked) {
        const attachment = validateContactFormAttachment(contactForm, { path: path + '.contactForm' });
        if (!attachment.ok) {
          for (const item of attachment.errors) push(item.code, item.path, item.message);
        }
        contactFormChecked = true;
      }
    }
  });
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}
