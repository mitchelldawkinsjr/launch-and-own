// WS22 independent integration review engine (M4 hub #313, work thread #383).
//
// Pure ESM review of the live M4 integration over:
// - registry consistency (WS17 reconciled registry, WS20 catalog/registry/snapshots);
// - dependency loading, package manifests, core purity and boundary isolation;
// - license, asset rights and fictional provenance;
// - scoped theme isolation across pages, modules and brand overrides;
// - repeatability and deterministic exact output;
// - fixture coverage and reuse;
// - the WS21 visual/accessibility acceptance gate at the exact live revision;
// - measured mobile performance evidence with recorded conditions and exceptions.
//
// No Node built-ins, DOM globals, dynamic imports, network calls or callbacks.

import {
  WS22_FIXTURES,
  WS22_FIXTURE_PATHS,
  ws2,
  ws3,
  ws4,
  ws5,
  ws6,
  ws10,
  ws17,
  ws18,
  ws19,
  ws20,
  ws21
} from './repository.mjs';
import {
  WS22_LIMITS,
  WS22_NOTICE,
  WS22_REVIEWER,
  WS22_REVIEW_AREAS,
  WS22_REVIEW_AREA_IDS,
  WS22_REVIEW_SCHEMA,
  WS22_REVIEW_VERSION
} from './contract.mjs';
import {
  buildWs22LandingPages,
  validateWs22PerformanceReport
} from './performance.mjs';
import {
  boundedString,
  canonicalJson,
  checkOptions,
  digestText,
  finalizeValidation,
  freezeDeep,
  isHex16,
  isHex64,
  isPlainObject,
  makeError
} from './shared.mjs';

const NODE_IMPORT = /(?:^|\n)\s*(?:import|export)[^\n]*from\s+['"]node:/;
const DYNAMIC_IMPORT = /\bimport\s*\(/;
const NETWORK_CALL = /\bfetch\s*\(/;
const DOM_ACCESS = new RegExp('\\b(?:win' + 'dow|globalThis)\\s*\\.|\\bdocument\\.(?:querySelector|querySelectorAll|createElement|createTextNode|getElementById|body|head|addEventListener|documentElement|write)\\b');
const ADAPTER_FILE = /(?:^|\/)(?:cli|demo|browser-evidence|repository|run-checks)\.mjs$/;
const WS22_ADAPTER_FILES = Object.freeze(['cli.mjs', 'run-checks.mjs']);
const WS22_CORE_FILES = Object.freeze([
  'contract.mjs',
  'shared.mjs',
  'performance.mjs',
  'review.mjs',
  'handoff.mjs',
  'index.mjs'
]);
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/g;
const SCOPE_PATTERN = /^lo-[0-9a-f]{12}$/;
const CSS_SCOPE_REF = /\[data-lo-scope="(lo-[0-9a-f]{12})"\]/g;
const TOKEN_DECL = /--lo-[a-z0-9-]+\s*:/g;

function check(id, title, body) {
  const findings = [];
  const push = (code, path, message) => findings.push(makeError({ code, path, message }));
  try {
    body({ push });
  } catch (caught) {
    push('check_exception', '', caught instanceof Error ? caught.message : 'Unexpected check error');
  }
  return freezeDeep({
    id,
    title,
    ok: findings.length === 0,
    findings
  });
}

function summarizeArea(id, title, checks, extra = {}) {
  const list = checks.map(entry => entry);
  const failed = list.filter(entry => !entry.ok);
  return freezeDeep({
    id,
    title,
    ok: failed.length === 0,
    checkCount: list.length,
    passed: list.length - failed.length,
    failed: failed.length,
    checks: list,
    ...extra
  });
}

function sourceImportSpecifiers(source) {
  return [...source.matchAll(/^(?:import|export)\s+[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
}

function emailsIn(text) {
  return [...String(text).matchAll(EMAIL_PATTERN)].map(match => match[0]);
}

function allEmailsReserved(text) {
  return emailsIn(text).every(email => email.endsWith('.example'));
}

function auditScopedHtml(html, stylesheet, siteScopes) {
  const issues = [];
  const scopes = new Set();
  for (const match of html.matchAll(/data-lo-scope="([^"]+)"/g)) {
    if (!SCOPE_PATTERN.test(match[1])) issues.push('invalid_scope_attribute');
    scopes.add(match[1]);
  }
  const rootMatch = /class="lo-root" data-lo-scope="([^"]+)"/.exec(html);
  const rootScope = rootMatch ? rootMatch[1] : null;
  const styleMatch = /<style>([\s\S]*?)<\/style>/.exec(html);
  if (!styleMatch && !stylesheet) return { issues: [...issues, 'missing_style_block'], scopes, rootScope, cssScopeRefs: new Set(), tokenCount: 0 };
  const style = stylesheet ?? styleMatch[1];
  if (/:root\b|\bhtml\s*\{|\bbody\s*\{/.test(style)) issues.push('global_selector_present');
  if (/@import\b/i.test(style)) issues.push('css_import_present');
  if (/url\s*\(/i.test(style)) issues.push('css_url_present');
  const cssScopeRefs = new Set();
  for (const match of style.matchAll(CSS_SCOPE_REF)) cssScopeRefs.add(match[1]);
  for (const scope of cssScopeRefs) {
    if (!(siteScopes ?? scopes).has(scope)) issues.push('css_scope_missing_in_document:' + scope);
  }
  const stack = [];
  let buffer = '';
  let declarationBuffer = '';
  let scopedTokens = 0;
  const pushRule = selector => {
    for (const part of selector.split(',')) {
      const candidate = part.trim();
      if (!candidate.startsWith('[data-lo-scope="lo-')) {
        issues.push('unscoped_css_selector');
        return false;
      }
      const scopeMatch = /^\[data-lo-scope="([^"]+)"\]/.exec(candidate);
      if (!scopeMatch || !SCOPE_PATTERN.test(scopeMatch[1]) || !scopes.has(scopeMatch[1])) {
        issues.push('invalid_css_scope_selector');
        return false;
      }
    }
    return true;
  };
  for (const char of style) {
    if (char === '{') {
      const selector = buffer.trim();
      buffer = '';
      if (selector.length === 0) {
        issues.push('empty_css_selector');
        stack.push('invalid');
      } else if (selector.startsWith('@')) {
        stack.push('at');
      } else {
        pushRule(selector);
        stack.push('rule');
        declarationBuffer = '';
      }
    } else if (char === '}') {
      const top = stack.pop();
      if (top === 'rule') {
        scopedTokens += (declarationBuffer.match(TOKEN_DECL) ?? []).length;
        declarationBuffer = '';
      }
      buffer = '';
    } else if (stack[stack.length - 1] === 'rule') {
      declarationBuffer += char;
    } else {
      buffer += char;
    }
  }
  const totalTokens = (style.match(TOKEN_DECL) ?? []).length;
  if (totalTokens === 0) issues.push('missing_theme_tokens');
  if (totalTokens > 0 && scopedTokens !== totalTokens) issues.push('unscoped_token_declaration');
  if (stack.length !== 0) issues.push('unbalanced_css_braces');
  return {
    issues: [...new Set(issues)],
    scopes,
    rootScope,
    cssScopeRefs,
    tokenCount: totalTokens,
    scopedTokens
  };
}

function findFinding(area, code) {
  return (area.checks ?? []).some(entry => entry.findings.some(finding => finding.code === code));
}

export function evaluateRegistryArea(snapshot, preview) {
  const catalog = preview.catalog;
  const checks = [];

  checks.push(check('ws17-reconciled-registry', 'Reconciled WS17 registry keeps 35 unique variants across 18 families with version 1 schemas and deterministic descriptors', ({ push }) => {
    const ids = [...ws17.WS17_VARIANT_IDS];
    if (ids.length !== 35) push('variant_count_mismatch', 'ws17', 'Expected 35 WS17 variants');
    if (new Set(ids).size !== ids.length) push('duplicate_variant_id', 'ws17', 'WS17 variant ids must be unique');
    if (ws17.WS17_FAMILY_IDS.length !== 18) push('family_count_mismatch', 'ws17', 'Expected 18 WS17 families');
    if (ws17.WS17_REGISTRY_ID !== 'launch-and-own/ws17-reconciled-registry') push('registry_id_changed', 'ws17', 'WS17 registry id changed');
    if (catalog.variantCount !== 35 || catalog.familyCount !== 18) push('catalog_counts_mismatch', 'catalog', 'WS20 catalog must report 35 variants / 18 families');
    if (catalog.fixtures?.caseCount !== 70 || catalog.fixtures?.countsByPreset?.fieldnote !== 35 || catalog.fixtures?.countsByPreset?.signal !== 35) {
      push('fixture_case_count_mismatch', 'catalog.fixtures', 'Expected 70 fixture cases (35 fieldnote + 35 signal)');
    }
    if (canonicalJson(catalog.variantIds) !== canonicalJson(ids)) push('variant_order_mismatch', 'catalog.variantIds', 'WS20 catalog variant order must match WS17');
    if (canonicalJson(catalog.families.map(family => family.family)) !== canonicalJson([...ws17.WS17_FAMILY_IDS])) {
      push('family_order_mismatch', 'catalog.families', 'WS20 catalog family order must match WS17');
    }
    const digests = new Set();
    for (const variant of catalog.variants) {
      const path = 'catalog.variants.' + variant.id;
      if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(variant.id)) push('invalid_variant_id', path, 'Variant id must be <family>.<variant>');
      if (!ws17.WS17_FAMILY_IDS.includes(variant.family)) push('unknown_family', path, 'Variant family is not in the reconciled family list');
      if (!['shell', 'content'].includes(variant.kind)) push('invalid_kind', path, 'Variant kind must be shell or content');
      if (variant.version !== 1 || variant.contractVersion !== 1 || variant.descriptorVersion !== 1 || variant.schemaVersion !== 1) {
        push('version_mismatch', path, 'Variant version/schema fields must stay at 1');
      }
      if (!isPlainObject(variant.propSchema) || !isPlainObject(variant.props) || !Array.isArray(variant.props.fieldNames)) {
        push('prop_schema_missing', path, 'Variant requires a typed prop schema and props summary');
      } else if (canonicalJson([...variant.props.fieldNames].sort()) !== canonicalJson(Object.keys(variant.propSchema.fields ?? {}).sort())) {
        push('prop_fields_mismatch', path, 'Props field list must match the typed prop schema');
      }
      if (!isHex64(variant.descriptorDigest)) push('descriptor_digest_missing', path, 'Variant requires a 64-character descriptor digest');
      if (digests.has(variant.descriptorDigest)) push('duplicate_descriptor_digest', path, 'Variant descriptors must be unique');
      digests.add(variant.descriptorDigest);
      if (!ws17.getWs17Descriptor(variant.id)) push('ws17_descriptor_missing', path, 'Live WS17 descriptor is missing');
      const cases = variant.fixture?.cases ?? [];
      const presets = cases.map(entry => entry.preset).sort();
      if (cases.length !== 2 || canonicalJson(presets) !== canonicalJson(['fieldnote', 'signal'])) {
        push('fixture_cases_missing', path, 'Each variant requires fieldnote and signal fixture cases');
      }
      for (const entry of cases) {
        if (entry.moduleId !== variant.id) push('fixture_case_variant_mismatch', path, 'Fixture case moduleId must match its variant');
        if (entry.previewPath !== 'modules/' + variant.id + '/' + entry.preset + '/index.html') {
          push('fixture_preview_path_mismatch', path, 'Fixture case preview path is not deterministic');
        }
      }
    }
    for (const family of catalog.families) {
      if (family.count !== family.variants.length) push('family_count_mismatch', 'catalog.families.' + family.family, 'Family count must match its variants');
    }
  }));

  checks.push(check('ws20-registry-fixture-current', 'Committed WS20 machine-readable registry fixture matches the live catalog/registry and AI guide', ({ push }) => {
    const liveRegistry = ws20.buildWs20Registry({ catalog });
    const committed = snapshot?.ws22?.ws20Snapshots?.registry;
    if (!isPlainObject(committed)) {
      push('registry_fixture_missing', 'snapshot.ws22.ws20Snapshots.registry', 'Committed registry.ws20.json fixture is missing from the snapshot');
    } else if (canonicalJson(committed) !== canonicalJson(liveRegistry)) {
      push('registry_fixture_stale', 'registry.ws20.json', 'Committed machine-readable registry fixture does not match live WS20 output');
    }
    const liveValidation = ws20.validateWs20Registry(liveRegistry);
    if (!liveValidation.ok) push('registry_validation_failed', 'registry.json', liveValidation.formattedErrors.slice(0, 2).join('; '));
    if (liveRegistry.catalog?.variantCount !== 35 || liveRegistry.catalog?.familyCount !== 18) {
      push('registry_catalog_counts_mismatch', 'registry.catalog', 'Registry must expose the 35-variant / 18-family catalog');
    }
    const ai = liveRegistry.ai;
    if (!isPlainObject(ai) || ai.schema !== ws20.WS20_AI_GUIDE_SCHEMA) push('ai_guide_missing', 'registry.ai', 'Registry must expose the machine-readable AI guide');
    if (isPlainObject(ai)) {
      for (const key of ['entryPoints', 'whereToEdit', 'workflow', 'constraints', 'variantSelection']) {
        if (!ai[key]) push('ai_guide_incomplete', 'registry.ai.' + key, 'AI guide requires ' + key);
      }
      if (ai.variantSelection?.variantCount !== 35 || ai.variantSelection?.familyCount !== 18) {
        push('ai_variant_selection_mismatch', 'registry.ai.variantSelection', 'AI guide variant/family counts must match the registry');
      }
    }
    const serialized = JSON.stringify(liveRegistry);
    if (/\bfunction\s*\(|\[Function/.test(serialized)) push('registry_executable_value', 'registry', 'Registry must contain JSON data only');
  }));

  checks.push(check('frozen-default-registry-unchanged', 'The frozen 14-variant WS5 default registry stays separate from the reconciled registry', ({ push }) => {
    const defaultRegistry = ws5.DEFAULT_MODULE_REGISTRY;
    if (!defaultRegistry || !Array.isArray(defaultRegistry.modules)) {
      push('default_registry_missing', 'ws5.DEFAULT_MODULE_REGISTRY', 'WS5 default module registry is unavailable');
      return;
    }
    if (defaultRegistry.modules.length !== 14) push('default_registry_count_changed', 'ws5.DEFAULT_MODULE_REGISTRY', 'Frozen default registry must stay at 14 variants');
    if (!Array.isArray(ws2.MODULE_IDS) || ws2.MODULE_IDS.length !== 14) push('ws2_module_count_changed', 'ws2.MODULE_IDS', 'WS2 frozen module list must stay at 14 variants');
    if (ws17.WS17_CONTRACT?.defaultRegistryCount !== 14) push('ws17_default_count_changed', 'ws17.contract', 'WS17 must record the frozen 14-variant default registry');
  }));

  return summarizeArea('registry', WS22_REVIEW_AREAS[0].title, checks, {
    variantCount: catalog.variantCount,
    familyCount: catalog.familyCount,
    fixtureCaseCount: catalog.fixtures?.caseCount ?? 0
  });
}

export function evaluateDependencyArea(snapshot, preview, liveRegistry) {
  const checks = [];

  checks.push(check('package-manifests-zero-runtime-deps', 'Root and package manifests stay private, ESM, workspace-free with zero runtime dependencies', ({ push }) => {
    const pkg = snapshot?.packageJson;
    if (!isPlainObject(pkg)) {
      push('missing_package_json', 'package.json', 'Root package manifest is unavailable');
      return;
    }
    if (pkg.private !== true) push('root_package_not_private', 'package.json.private', 'Root package must stay private');
    if (pkg.type !== 'module') push('root_package_not_esm', 'package.json.type', 'Root package must stay ESM');
    for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'workspaces']) {
      if (Object.hasOwn(pkg, field)) push('unexpected_root_dependency_field', 'package.json.' + field, 'Root package must not declare ' + field);
    }
    const devKeys = Object.keys(pkg.devDependencies ?? {}).sort();
    if (canonicalJson(devKeys) !== canonicalJson(['@axe-core/playwright', '@playwright/test', 'playwright'])) {
      push('unexpected_dev_dependency_set', 'package.json.devDependencies', 'Dev dependencies must stay the reviewed Playwright/axe set');
    }
    const manifests = snapshot?.packageManifests;
    if (!isPlainObject(manifests) || !Object.hasOwn(manifests, 'packages/site-spec/package.json')) {
      push('missing_site_spec_manifest', 'packages/site-spec/package.json', 'site-spec package manifest must be inspected');
      return;
    }
    for (const [path, manifest] of Object.entries(manifests)) {
      if (!path.startsWith('packages/site-spec/')) push('unexpected_package_manifest', path, 'Unexpected package manifest outside site-spec');
      if (!isPlainObject(manifest)) {
        push('invalid_package_manifest', path, 'Package manifest must be an object');
        continue;
      }
      if (manifest.private !== true) push('package_not_private', path + '.private', 'Package must stay private');
      if (manifest.type !== 'module') push('package_not_esm', path + '.type', 'Package must stay ESM');
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'workspaces']) {
        if (Object.hasOwn(manifest, field)) push('unexpected_package_dependency_field', path + '.' + field, 'Package must stay zero-dependency and workspace-free');
      }
    }
  }));

  checks.push(check('core-modules-pure-esm', 'Core package modules stay free of Node built-ins, DOM globals, dynamic imports and network calls', ({ push }) => {
    const files = snapshot?.sourceFiles;
    if (!isPlainObject(files) || Object.keys(files).length === 0) {
      push('missing_package_sources', 'packages/site-spec/src', 'Package source files must be inspected');
      return;
    }
    for (const [path, source] of Object.entries(files)) {
      if (typeof source !== 'string') continue;
      const isAdapter = ADAPTER_FILE.test(path);
      if (isAdapter) {
        if (DYNAMIC_IMPORT.test(source)) push('adapter_dynamic_import', path, 'Node adapter must not use dynamic imports');
        if (NETWORK_CALL.test(source)) push('adapter_network_call', path, 'Node adapter must not make network calls');
        for (const specifier of sourceImportSpecifiers(source)) {
          const allowed = specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('node:') ||
            (path.endsWith('ws9-compose/browser-evidence.mjs') && specifier === 'playwright');
          if (!allowed) push('adapter_unexpected_import', path, 'Unexpected adapter import: ' + specifier);
        }
        continue;
      }
      if (NODE_IMPORT.test(source)) push('core_node_builtin', path, 'Core module must not import Node built-ins');
      if (DYNAMIC_IMPORT.test(source)) push('core_dynamic_import', path, 'Core module must not use dynamic imports');
      if (NETWORK_CALL.test(source)) push('core_network_call', path, 'Core module must not make network calls');
      if (DOM_ACCESS.test(source)) push('core_dom_global', path, 'Core module must not use DOM globals');
      for (const specifier of sourceImportSpecifiers(source)) {
        if (specifier.startsWith('node:')) push('core_node_builtin', path, 'Core module must not import Node built-ins');
        if (path.startsWith('packages/site-spec/src/ws22-independent/') && !specifier.startsWith('./')) {
          push('core_unexpected_import', path, 'WS22 core module imports must stay inside its slice: ' + specifier);
        }
      }
    }
    for (const name of WS22_CORE_FILES) {
      const path = 'packages/site-spec/src/ws22-independent/' + name;
      if (typeof files[path] !== 'string') {
        push('missing_ws22_core_source', path, 'Expected WS22 core module is missing');
        continue;
      }
      if (/\bprocess\./.test(files[path])) push('core_process_global', path, 'WS22 core module must not use the Node process global');
    }
    const repositoryPath = 'packages/site-spec/src/ws22-independent/repository.mjs';
    if (typeof files[repositoryPath] !== 'string') {
      push('missing_ws22_repository', repositoryPath, 'Expected WS22 live sibling bridge is missing');
    } else {
      const source = files[repositoryPath];
      if (NODE_IMPORT.test(source) || DYNAMIC_IMPORT.test(source) || NETWORK_CALL.test(source) || DOM_ACCESS.test(source) ||
        sourceImportSpecifiers(source).some(specifier => specifier.startsWith('node:'))) {
        push('repository_not_pure', repositoryPath, 'WS22 repository bridge must stay pure ESM with no Node/DOM/network access');
      }
    }
    for (const name of WS22_ADAPTER_FILES) {
      const path = 'packages/site-spec/src/ws22-independent/' + name;
      if (typeof files[path] !== 'string') push('missing_ws22_adapter', path, 'Expected WS22 Node adapter is missing');
    }
  }));

  checks.push(check('live-sibling-imports-resolve', 'Live sibling slice exports and bundled fixtures required by WS22 load and resolve', ({ push }) => {
    const required = [
      ['ws2.sha256Hex', ws2.sha256Hex],
      ['ws2.validateScopedCss', ws2.validateScopedCss],
      ['ws3.validateRenderedHtml', ws3.validateRenderedHtml],
      ['ws3.utf8ByteLength', ws3.utf8ByteLength],
      ['ws4.resolveAppearance', ws4.resolveAppearance],
      ['ws5.DEFAULT_MODULE_REGISTRY', ws5.DEFAULT_MODULE_REGISTRY],
      ['ws6.buildModuleDependencyPlan', ws6.buildModuleDependencyPlan],
      ['ws10.evaluateLicenseReview', ws10.evaluateLicenseReview],
      ['ws17.WS17_VARIANT_IDS', ws17.WS17_VARIANT_IDS],
      ['ws18.composeWs18Site', ws18.composeWs18Site],
      ['ws19.composeWs19Site', ws19.composeWs19Site],
      ['ws20.composeWs20Preview', ws20.composeWs20Preview],
      ['ws20.getWs20BundledSiteInputs', ws20.getWs20BundledSiteInputs],
      ['ws21.buildWs21Matrix', ws21.buildWs21Matrix],
      ['ws21.validateWs21BrowserReport', ws21.validateWs21BrowserReport],
      ['ws21.evaluateWs21Acceptance', ws21.evaluateWs21Acceptance]
    ];
    for (const [name, value] of required) {
      if (value === undefined || value === null) push('sibling_export_missing', name, 'Required live sibling export is missing');
    }
    if (!Array.isArray(ws17.WS17_VARIANT_IDS) || ws17.WS17_VARIANT_IDS.length !== 35) push('ws17_variants_unavailable', 'ws17', 'WS17 variant list unavailable');
    if (!Array.isArray(ws18.WS18_INDUSTRY_PRESETS) || ws18.WS18_INDUSTRY_PRESETS.length !== 4) push('ws18_presets_unavailable', 'ws18', 'WS18 industry presets unavailable');
    for (const key of Object.keys(WS22_FIXTURE_PATHS.industry)) {
      if (!isPlainObject(WS22_FIXTURES.industry[key])) push('fixture_missing', 'WS22_FIXTURES.industry.' + key, 'Industry fixture could not be loaded');
    }
    for (const key of Object.keys(WS22_FIXTURE_PATHS.site)) {
      if (!isPlainObject(WS22_FIXTURES.site[key])) push('fixture_missing', 'WS22_FIXTURES.site.' + key, 'Site fixture could not be loaded');
    }
    if (!isPlainObject(preview) || preview.ok !== true) push('preview_unavailable', 'preview', 'Live WS20 preview bundle is unavailable');
    if (!isPlainObject(liveRegistry) || liveRegistry.schema !== ws20.WS20_REGISTRY_SCHEMA) push('registry_unavailable', 'registry', 'Live WS20 registry is unavailable');
  }));

  checks.push(check('bundled-specs-validate-live-entries', 'Every bundled spec validates and composes through the live WS18/WS19/WS20 entry points with no missing dependencies', ({ push }) => {
    const inputs = ws20.getWs20BundledSiteInputs();
    if (!Array.isArray(inputs) || inputs.length !== 6) push('bundled_inputs_mismatch', 'bundledSiteInputs', 'Expected six bundled site inputs');
    for (const input of inputs) {
      const checked = ws20.validateWs20SiteInput(input.spec, {
        scopeKey: input.scopeKey,
        origin: input.origin,
        kind: input.kind
      });
      if (!checked.ok) push('spec_validation_failed', input.id, 'Live WS20 validation refused bundled spec: ' + checked.formattedErrors.slice(0, 2).join('; '));
      if (input.kind === 'industry') {
        const validated = ws18.validateWs18Spec(input.spec);
        if (!validated.ok) push('ws18_validation_failed', input.id, 'WS18 validation refused bundled industry spec');
        const bundle = ws18.composeWs18Site(input.spec, { scopeKey: input.scopeKey, origin: input.origin });
        if (!bundle.ok) push('ws18_composition_failed', input.id, 'WS18 composition failed for bundled spec');
        if (bundle.dependencies?.missing?.length !== 0 || bundle.dependencies?.summary?.missingCount !== 0) {
          push('dependency_missing', input.id, 'WS18 dependency plan reported missing dependencies');
        }
        if (bundle.exportManifest?.provenance?.specDigest !== preview.config.sites.find(site => site.id === input.id)?.specDigest) {
          push('provenance_digest_mismatch', input.id, 'WS18 provenance spec digest does not match the preview config');
        }
      } else {
        const validated = ws19.validateWs19Spec(input.spec);
        if (!validated.ok) push('ws19_validation_failed', input.id, 'WS19 validation refused bundled site spec');
        const routeCheck = ws19.validateWs19RoutePlan(validated.routePlan, {
          layout: input.spec.site.layout,
          services: input.spec.collections.services,
          articles: input.spec.collections.articles
        });
        if (!routeCheck.ok) push('route_plan_invalid', input.id, 'WS19 route plan validation failed');
        const bundle = ws19.composeWs19Site(input.spec, { scopeKey: input.scopeKey, origin: input.origin });
        if (!bundle.ok) push('ws19_composition_failed', input.id, 'WS19 composition failed for bundled spec');
        if (bundle.exportManifest?.provenance?.specDigest !== preview.config.sites.find(site => site.id === input.id)?.specDigest) {
          push('provenance_digest_mismatch', input.id, 'WS19 provenance spec digest does not match the preview config');
        }
      }
    }
  }));

  const previewValidation = ws20.validateWs20PreviewBundle(preview, { expectedPreviewDigest: preview.previewDigest });
  checks.push(check('preview-bundle-validation', 'The exact WS20 preview bundle passes every WS20 catalog/config/registry/policy/bundle validator', ({ push }) => {
    if (!previewValidation.ok) push('preview_bundle_invalid', 'preview', previewValidation.formattedErrors.slice(0, 2).join('; '));
    for (const [name, result] of [
      ['catalog', ws20.validateWs20Catalog(preview.catalog, { expectedDigest: preview.catalog.catalogDigest })],
      ['config', ws20.validateWs20PreviewConfig(preview.config, { expectedDigest: preview.config.configDigest })],
      ['registry', ws20.validateWs20Registry(liveRegistry)],
      ['policy', ws20.validateWs20PreviewPolicy(preview)]
    ]) {
      if (!result.ok) push(name + '_validation_failed', name, result.formattedErrors?.slice(0, 2).join('; ') ?? name + ' validation failed');
    }
    if (preview.summary?.noExecutableContent !== true || preview.summary?.noRemoteAssets !== true || preview.summary?.noPaidOrLiveServices !== true) {
      push('preview_safety_summary_mismatch', 'preview.summary', 'Preview summary must record no executable content, no remote assets and no paid/live services');
    }
  }));

  return summarizeArea('dependencyLoading', WS22_REVIEW_AREAS[1].title, checks, {
    sourceFileCount: Object.keys(snapshot?.sourceFiles ?? {}).length
  });
}

export function evaluateLicenseProvenanceArea(snapshot, preview) {
  const checks = [];

  checks.push(check('ws10-license-review', 'Existing WS10 license, lockfile, package-manifest and vendor checks still pass', ({ push }) => {
    const license = ws10.evaluateLicenseReview(snapshot);
    if (!license.ok) {
      const failed = (license.checks ?? []).filter(entry => !entry.ok);
      if (failed.length === 0) push('license_review_failed', 'ws10', 'WS10 license review failed');
      for (const entry of failed) {
        const first = entry.findings?.[0];
        push('license_check_failed', 'ws10.' + entry.id, first ? (first.code + ' - ' + first.message) : 'WS10 license check failed');
      }
    }
    if (!Number.isInteger(license.checkCount) || license.checkCount < 7) push('license_check_count_changed', 'ws10', 'Expected the reviewed WS10 license checks');
  }));

  checks.push(check('asset-rights-owned-css-only', 'Industry demo media is owned CSS-only artwork with matching provenance digests and no licensing claims', ({ push }) => {
    for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
      const spec = WS22_FIXTURES.industry[preset.id];
      if (!isPlainObject(spec)) {
        push('industry_fixture_missing', preset.id, 'Missing industry fixture for preset ' + preset.id);
        continue;
      }
      const bundle = ws18.composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
      const rights = bundle.assetRights;
      if (!isPlainObject(rights) || rights.count <= 0 || rights.count !== rights.ownedCount) {
        push('asset_rights_count_mismatch', preset.id, 'Every artwork frame must be counted and owned');
        continue;
      }
      if (rights.artwork?.rights !== 'owned' || rights.artwork?.source !== 'packages/site-spec/design-system/primitives.mjs') {
        push('asset_artwork_provenance', preset.id, 'Artwork must record owned rights and the design-system primitives source');
      }
      const recomputed = typeof rights.artwork?.css === 'string' ? ws2.sha256Hex(rights.artwork.css) : null;
      if (!isHex64(rights.artwork?.sha256 ?? '') || recomputed !== rights.artwork.sha256) {
        push('asset_artwork_digest', preset.id, 'Artwork CSS digest does not match its provenance record');
      }
      const items = Array.isArray(rights.items) ? rights.items : [];
      if (items.length !== rights.count || items.some(item => item.rights !== 'owned' || item.artworkId !== preset.id)) {
        push('asset_item_rights_mismatch', preset.id, 'Every artwork item must be owned and match its industry artwork');
      }
      if (rights.policy?.requiredRightsValue !== 'owned' || canonicalJson(rights.policy?.rightsValues) !== canonicalJson(['owned'])) {
        push('asset_rights_policy_changed', preset.id, 'Asset rights policy must allow owned rights only');
      }
      const html = bundle.files.filter(file => file.contentType?.startsWith('text/html')).map(file => file.content).join('\n');
      if (/licensed/i.test(html + canonicalJson(spec))) push('unsupported_license_claim', preset.id, 'Demo output/spec must not claim a third-party license');
      if (/<(?:img|picture|script|iframe|video|audio|object|embed|form)\b/i.test(html)) push('active_or_remote_media', preset.id, 'Demo output must stay CSS-only with no active/remote media');
      if (/\bsrc\s*=|url\s*\(|@import\b/i.test(html)) push('remote_asset_reference', preset.id, 'Demo output must not reference src, CSS url() or imports');
      if (!allEmailsReserved(html)) push('non_reserved_demo_email', preset.id, 'Rendered emails must use reserved .example domains');
    }
  }));

  checks.push(check('fictional-demo-data-reserved', 'All bundled fixtures use fictional demo data and reserved .example emails with no external URLs', ({ push }) => {
    const fixtureGroups = [
      ...Object.entries(WS22_FIXTURES.industry),
      ...Object.entries(WS22_FIXTURES.site)
    ];
    for (const [id, fixture] of fixtureGroups) {
      const text = JSON.stringify(fixture);
      if (!/fictional/i.test(text)) push('fictional_marker_missing', id, 'Fixture must mark its demo data as fictional');
      if (!allEmailsReserved(text)) push('non_reserved_demo_email', id, 'Fixture emails must end with .example');
      const urls = [...text.matchAll(/https?:\/\/[^\s"']+/g)].map(match => match[0]);
      if (urls.length > 0) push('fixture_external_url', id, 'Fixtures must not contain external URLs: ' + urls[0].slice(0, 80));
    }
    for (const file of preview.files) {
      if (!file.contentType?.startsWith('text/html')) continue;
      if (!allEmailsReserved(file.content)) push('non_reserved_demo_email', file.localPath, 'Rendered preview emails must end with .example');
      if (/\bhref\s*=\s*["']https?:\/\//i.test(file.content)) push('remote_link', file.localPath, 'Preview pages must not link to external URLs');
    }
  }));

  checks.push(check('provenance-digests-and-secrecy', 'Composed bundles retain provenance digests, keep scope keys out of output and contain no secrets', ({ push }) => {
    const inputs = ws20.getWs20BundledSiteInputs();
    const serialized = JSON.stringify(preview);
    for (const input of inputs) {
      if (serialized.includes(input.scopeKey)) push('scope_key_leak', input.id, 'Runtime scopeKey must never be emitted in preview output');
    }
    if (!allEmailsReserved(serialized)) push('non_reserved_demo_email', 'preview', 'Preview output must use reserved .example emails only');
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(serialized)) push('private_key_material', 'preview', 'Preview output contains private key material');
    for (const site of preview.config.sites) {
      if (!isHex64(site.specDigest) || !isHex64(site.approvalDigest) || !isHex64(site.previewDigest) || !isHex64(site.filesDigest)) {
        push('provenance_digest_missing', site.id, 'Preview config site requires spec, approval, preview and files digests');
      }
      if (site.previewRoot !== 'sites/' + site.id + '/') push('preview_root_mismatch', site.id, 'Preview root must be deterministic per site id');
    }
    for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
      const spec = WS22_FIXTURES.industry[preset.id];
      const bundle = ws18.composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
      const provenance = bundle.exportManifest?.provenance;
      if (!isPlainObject(provenance) || !isHex64(provenance.specDigest) || provenance.renderer !== 'launch-and-own/design-renderer') {
        push('provenance_missing', preset.id, 'Industry bundle requires provenance with spec digest and renderer');
      }
      if (provenance?.assetStatus !== 'none' || provenance?.source !== 'generated') {
        push('provenance_asset_status', preset.id, 'Industry provenance must stay generated with no uploaded assets');
      }
    }
  }));

  return summarizeArea('licenseProvenance', WS22_REVIEW_AREAS[2].title, checks);
}

export function evaluateThemeIsolationArea(preview) {
  const checks = [];

  checks.push(check('scoped-pages-theme-isolation', 'Every site page confines CSS tokens and selectors to its derived lo-scopes with unique root scopes', ({ push }) => {
    const siteRoots = new Map();
    const siteScopes = new Map();
    for (const site of preview.config.sites) {
      const pageFiles = preview.files.filter(file => file.kind === 'page' && file.siteId === site.id);
      if (pageFiles.length !== site.pages.length) push('site_page_files_mismatch', site.id, 'Preview page file count must match config pages');
      const rootScopes = new Set();
      const scopes = new Set();
      const allScopes = new Set(pageFiles.flatMap(file =>
        [...file.content.matchAll(/data-lo-scope="([^"]+)"/g)].map(match => match[1])));
      for (const file of pageFiles) {
        const stylesheet = preview.files.find(entry => entry.kind === 'stylesheet' && entry.siteId === file.siteId);
        const audit = auditScopedHtml(file.content, stylesheet?.content, allScopes);
        for (const issue of audit.issues) push(issue, file.localPath, 'Scoped theme audit failed: ' + issue);
        if (!audit.rootScope || !SCOPE_PATTERN.test(audit.rootScope)) push('missing_root_scope', file.localPath, 'Page must expose a derived root data-lo-scope');
        else rootScopes.add(audit.rootScope);
        for (const scope of audit.scopes) scopes.add(scope);
        if (audit.tokenCount !== 63) push('token_count_mismatch', file.localPath, 'Expected 63 frozen theme tokens in the page style block');
        if (audit.cssScopeRefs.size === 0) push('missing_css_scope_selector', file.localPath, 'Page CSS must be scoped with [data-lo-scope] selectors');
        if (/\bstyle\s*=/i.test(file.content)) push('inline_style_attribute', file.localPath, 'Page must not use inline style attributes');
      }
      if (rootScopes.size !== 1) push('root_scope_inconsistent', site.id, 'All pages of a site must share one root scope');
      const root = [...rootScopes][0] ?? null;
      siteRoots.set(site.id, root);
      siteScopes.set(site.id, scopes);
      if (site.appearance?.contrastPasses !== true) push('appearance_contrast_failed', site.id, 'Resolved appearance must pass contrast');
    }
    const rootList = [...siteRoots.values()].filter(Boolean);
    if (new Set(rootList).size !== rootList.length) push('root_scope_collision', 'sites', 'Site root scopes must be unique across all six examples');
    const siteIds = [...siteScopes.keys()];
    for (let left = 0; left < siteIds.length; left += 1) {
      for (let right = left + 1; right < siteIds.length; right += 1) {
        const a = siteScopes.get(siteIds[left]);
        const b = siteScopes.get(siteIds[right]);
        for (const scope of a) {
          if (b.has(scope)) push('cross_site_scope_collision', siteIds[left] + '/' + siteIds[right], 'Scope id shared across sites: ' + scope);
        }
      }
    }
  }));

  checks.push(check('isolated-module-previews-scoped', 'All 70 isolated module previews confine CSS and theme tokens to derived lo-scopes', ({ push }) => {
    const modules = preview.files.filter(file => file.kind === 'module-preview');
    if (modules.length !== 70) push('module_preview_count_mismatch', 'preview.files', 'Expected 70 isolated module preview files');
    for (const file of modules) {
      const audit = auditScopedHtml(file.content);
      for (const issue of audit.issues) push(issue, file.localPath, 'Module preview scoped theme audit failed: ' + issue);
      if (audit.scopes.size === 0) push('missing_scope_attribute', file.localPath, 'Isolated preview must expose a data-lo-scope root');
      if (audit.cssScopeRefs.size === 0) push('missing_css_scope_selector', file.localPath, 'Isolated preview CSS must be scoped');
      if (audit.tokenCount !== 63) push('token_count_mismatch', file.localPath, 'Isolated preview must carry the 63 frozen tokens');
    }
  }));

  checks.push(check('brand-override-stays-local', 'A validated brand override stays local, keeps scope ids stable and never mutates the default preview', ({ push }) => {
    const input = ws20.getWs20BundledSiteInputs().find(entry => entry.id === 'industry-nonprofit');
    if (!isPlainObject(input)) {
      push('brand_probe_fixture_missing', 'industry-nonprofit', 'Nonprofit fixture is unavailable for the brand isolation probe');
      return;
    }
    const controls = {
      preset: 'signal',
      colorMode: 'light',
      density: 'compact',
      branding: { name: 'Edited Demo', accent: '#0b3a67', accentForeground: '#ffffff', focusRing: '#0b5cad' }
    };
    const beforeSpec = JSON.stringify(input.spec);
    const baseline = ws20.composeWs20SitePreview(input);
    const custom = ws20.composeWs20SitePreview({ ...input, brandControls: controls });
    if (!custom.ok) push('brand_override_failed', input.id, 'Validated brand override composition failed');
    if (custom.previewDigest === baseline.previewDigest) push('brand_override_not_applied', input.id, 'Brand override must change the composed preview digest');
    if (custom.appearance?.preset !== 'signal' || custom.appearance?.colorMode !== 'light' ||
      custom.appearance?.density !== 'compact' || custom.appearance?.brandName !== 'Edited Demo') {
      push('brand_override_appearance_mismatch', input.id, 'Composed appearance did not reflect the validated overrides');
    }
    const baselineHtml = baseline.files.find(file => file.contentType?.startsWith('text/html'))?.content ?? '';
    const customHtml = custom.files.find(file => file.contentType?.startsWith('text/html'))?.content ?? '';
    const baselineRoot = /class="lo-root" data-lo-scope="([^"]+)"/.exec(baselineHtml)?.[1] ?? null;
    const customRoot = /class="lo-root" data-lo-scope="([^"]+)"/.exec(customHtml)?.[1] ?? null;
    if (!baselineRoot || baselineRoot !== customRoot) push('brand_override_scope_changed', input.id, 'Brand override must not change derived scope ids');
    if (!custom.files.find(file => file.localPath === 'site.css').content.includes('#0b3a67') || baseline.files.find(file => file.localPath === 'site.css').content.includes('#0b3a67')) push('brand_override_token_leak', input.id, 'Override accent token must appear only in the edited preview');
    if (JSON.stringify(input.spec) !== beforeSpec) push('brand_override_mutated_input', input.id, 'Brand override must not mutate the input fixture object');
    const after = ws20.composeWs20Preview();
    if (after.previewDigest !== preview.previewDigest) push('brand_override_mutated_default', 'preview', 'Editing one preview must not change the default bundled preview');
    const otherSite = ws20.composeWs20SitePreview(ws20.getWs20BundledSiteInputs().find(entry => entry.id === 'industry-home-services'));
    if (otherSite.files.some(file => file.content.includes('#0b3a67') || file.content.includes('Edited Demo'))) {
      push('brand_override_cross_site_leak', 'industry-home-services', 'Edited brand values leaked into another site preview');
    }
  }));

  return summarizeArea('themeIsolation', WS22_REVIEW_AREAS[3].title, checks);
}

export function evaluateRepeatabilityArea(snapshot, preview) {
  const checks = [];

  checks.push(check('preview-recomposition-identical', 'Recomposing the bundled preview yields identical files and digests', ({ push }) => {
    const beforeInputs = canonicalJson(ws20.getWs20BundledSiteInputs());
    const again = ws20.composeWs20Preview();
    if (again.previewDigest !== preview.previewDigest) push('preview_digest_changed', 'previewDigest', 'Independent recomposition changed the preview digest');
    if (again.config.configDigest !== preview.config.configDigest) push('config_digest_changed', 'configDigest', 'Independent recomposition changed the config digest');
    if (again.catalog.catalogDigest !== preview.catalog.catalogDigest) push('catalog_digest_changed', 'catalogDigest', 'Independent recomposition changed the catalog digest');
    if (again.files.length !== preview.files.length) push('file_count_changed', 'files', 'Independent recomposition changed the file count');
    for (let index = 0; index < preview.files.length; index += 1) {
      const left = preview.files[index];
      const right = again.files[index];
      if (!right || left.localPath !== right.localPath || left.sha256 !== right.sha256 || left.content !== right.content || left.bytes !== right.bytes) {
        push('file_changed_on_recompose', left.localPath, 'File output changed between independent compositions');
      }
    }
    if (canonicalJson(ws20.getWs20BundledSiteInputs()) !== beforeInputs) push('bundled_inputs_mutated', 'bundledSiteInputs', 'Composition mutated bundled site inputs');
    const customInput = ws20.getWs20BundledSiteInputs().find(entry => entry.id === 'industry-nonprofit');
    ws20.composeWs20SitePreview({
      ...customInput,
      brandControls: {
        preset: 'signal',
        colorMode: 'light',
        density: 'compact',
        branding: { name: 'Edited Demo', accent: '#0b3a67', accentForeground: '#ffffff', focusRing: '#0b5cad' }
      }
    });
    const afterEdit = ws20.composeWs20Preview();
    if (afterEdit.previewDigest !== preview.previewDigest) push('edit_mutated_default_preview', 'previewDigest', 'Composing an edited spec mutated later bundled output');
  }));

  checks.push(check('site-and-spec-recomposition-identical', 'Each bundled site preview and the live WS18/WS19 compositions repeat byte-identically', ({ push }) => {
    for (const input of ws20.getWs20BundledSiteInputs()) {
      const first = ws20.composeWs20SitePreview(input);
      const second = ws20.composeWs20SitePreview(input);
      if (first.previewDigest !== second.previewDigest || first.filesDigest !== second.filesDigest) {
        push('site_preview_not_repeatable', input.id, 'Site preview digests changed between repeated compositions');
      }
      const configured = preview.config.sites.find(site => site.id === input.id);
      if (!configured || configured.previewDigest !== first.previewDigest || configured.filesDigest !== first.filesDigest) {
        push('config_preview_digest_mismatch', input.id, 'Preview config digest does not match a fresh site composition');
      }
      if (input.kind === 'industry') {
        const bundleA = ws18.composeWs18Site(input.spec, { scopeKey: input.scopeKey, origin: input.origin });
        const bundleB = ws18.composeWs18Site(input.spec, { scopeKey: input.scopeKey, origin: input.origin });
        if (bundleA.exportManifest.approvalDigest !== bundleB.exportManifest.approvalDigest ||
          canonicalJson(bundleA.files.map(file => file.sha256)) !== canonicalJson(bundleB.files.map(file => file.sha256))) {
          push('ws18_not_repeatable', input.id, 'WS18 composition changed between repeated runs');
        }
      } else {
        const bundleA = ws19.composeWs19Site(input.spec, { scopeKey: input.scopeKey, origin: input.origin });
        const bundleB = ws19.composeWs19Site(input.spec, { scopeKey: input.scopeKey, origin: input.origin });
        if (bundleA.exportManifest.approvalDigest !== bundleB.exportManifest.approvalDigest ||
          canonicalJson(bundleA.files.map(file => file.sha256)) !== canonicalJson(bundleB.files.map(file => file.sha256))) {
          push('ws19_not_repeatable', input.id, 'WS19 composition changed between repeated runs');
        }
      }
    }
  }));

  return summarizeArea('repeatability', WS22_REVIEW_AREAS[4].title, checks);
}

export function evaluateDeterministicOutputArea(snapshot, preview, liveRegistry) {
  const checks = [];
  const fileCounts = {};
  for (const file of preview.files) fileCounts[file.kind] = (fileCounts[file.kind] ?? 0) + 1;

  checks.push(check('exact-preview-shape-and-digests', 'The exact preview has the pinned 114-file shape, recomputed file digests and bound config/catalog/registry digests', ({ push }) => {
    if (preview.ok !== true || preview.exact !== true) push('preview_not_exact', 'preview', 'Preview must be ok and exact');
    if (preview.files.length !== 114) push('preview_file_count_mismatch', 'preview.files', 'Expected 114 preview files');
    const expectedCounts = {
      'catalog-index': 1,
      'preview-config': 1,
      registry: 1,
      page: 23,
      stylesheet: 6,
      'seo-sitemap': 6,
      'seo-robots': 6,
      'module-preview': 70
    };
    for (const [kind, count] of Object.entries(expectedCounts)) {
      if (fileCounts[kind] !== count) push('preview_file_kind_count_mismatch', 'preview.files.' + kind, 'Expected ' + count + ' ' + kind + ' files');
    }
    for (const file of preview.files) {
      if (file.sha256 !== ws2.sha256Hex(file.content)) push('file_digest_mismatch', file.localPath, 'File sha256 does not match content');
      if (file.bytes !== ws3.utf8ByteLength(file.content)) push('file_bytes_mismatch', file.localPath, 'File byte count does not match content');
      if (/\.\.|^\/|\\/.test(file.localPath)) push('unsafe_local_path', file.localPath, 'Preview file paths must stay relative');
      if (!['text/css; charset=utf-8', 'text/html; charset=utf-8', 'application/json; charset=utf-8', 'application/xml; charset=utf-8', 'text/plain; charset=utf-8'].includes(file.contentType)) {
        push('unexpected_content_type', file.localPath, 'Preview output must remain text/HTML/CSS/JSON/XML only');
      }
    }
    if (preview.summary.previewDigest !== preview.previewDigest) push('config_preview_digest_mismatch', 'preview.summary.previewDigest', 'Preview summary does not pin the preview digest');
    if (preview.summary.catalogDigest !== preview.catalog.catalogDigest) push('config_catalog_digest_mismatch', 'preview.summary.catalogDigest', 'Preview summary does not pin the catalog digest');
    if (preview.summary.registryDigest !== liveRegistry.registryDigest) push('config_registry_digest_mismatch', 'preview.summary.registryDigest', 'Preview summary does not pin the registry digest');
    const registryFile = preview.files.find(file => file.kind === 'registry');
    let parsedRegistry = null;
    try {
      parsedRegistry = JSON.parse(registryFile?.content ?? '');
    } catch {
      push('registry_file_invalid_json', 'registry.json', 'Preview registry file is not valid JSON');
    }
    if (parsedRegistry?.registryDigest !== liveRegistry.registryDigest) push('registry_file_digest_mismatch', 'registry.json', 'Preview registry file does not match the live registry digest');
    for (const jsonFile of preview.files.filter(file => file.kind === 'preview-config' || file.kind === 'registry')) {
      try {
        JSON.parse(jsonFile.content);
      } catch {
        push('invalid_json_file', jsonFile.localPath, 'Preview JSON file is invalid');
      }
    }
  }));

  checks.push(check('snapshots-and-fixtures-pinned', 'Committed WS20 snapshots and registry fixture match live deterministic output', ({ push }) => {
    const committed = snapshot?.ws22?.ws20Snapshots;
    if (!isPlainObject(committed)) {
      push('ws20_snapshots_missing', 'snapshot.ws22.ws20Snapshots', 'Committed WS20 snapshot evidence is missing');
      return;
    }
    const live = ws20.buildWs20Snapshots({ catalog: preview.catalog, registry: liveRegistry, bundle: preview });
    for (const key of ['registry', 'catalogSummary', 'previewConfig', 'modulePreviews', 'previewFiles']) {
      if (!isPlainObject(committed[key])) {
        push('committed_snapshot_missing', 'snapshots.' + key, 'Committed snapshot file is missing');
        continue;
      }
      if (canonicalJson(committed[key]) !== canonicalJson(live[key])) {
        push('committed_snapshot_stale', 'snapshots.' + key, 'Committed snapshot does not match live deterministic output');
      }
    }
    if (committed.catalogSummary?.catalogDigest !== preview.catalog.catalogDigest) push('snapshot_catalog_digest_mismatch', 'catalog-summary', 'Snapshot catalog digest is stale');
    if (committed.catalogSummary?.registryDigest !== liveRegistry.registryDigest) push('snapshot_registry_digest_mismatch', 'catalog-summary', 'Snapshot registry digest is stale');
    if (committed.previewConfig?.configDigest !== preview.config.configDigest) push('snapshot_config_digest_mismatch', 'preview-config', 'Snapshot config digest is stale');
    if (committed.previewFiles?.previewDigest !== preview.previewDigest) push('snapshot_preview_digest_mismatch', 'preview-files', 'Snapshot preview digest is stale');
    if (committed.modulePreviews?.caseCount !== 70 || committed.modulePreviews?.variantCount !== 35) {
      push('snapshot_module_count_mismatch', 'module-previews', 'Module snapshot must cover 35 variants / 70 cases');
    }
    if (Array.isArray(committed.previewFiles?.files) && committed.previewFiles.files.length !== 114) {
      push('snapshot_file_count_mismatch', 'preview-files', 'Preview file snapshot must pin 114 files');
    }
  }));

  checks.push(check('page-and-seo-output-bound', 'Composed site pages, routes and SEO files bind to exact digests with no volatile or executable values', ({ push }) => {
    for (const site of preview.config.sites) {
      const input = ws20.getWs20BundledSiteInputs().find(entry => entry.id === site.id);
      const fresh = ws20.composeWs20SitePreview(input);
      if (fresh.pageCount !== site.pages.length || fresh.routeCount !== site.routes.length) {
        push('site_count_mismatch', site.id, 'Configured page/route counts do not match fresh composition');
      }
      for (let index = 0; index < site.pages.length; index += 1) {
        const configPage = site.pages[index];
        const freshPage = fresh.pages[index];
        if (!freshPage || configPage.pageId !== freshPage.pageId || configPage.localPath !== freshPage.localPath ||
          configPage.sha256 !== freshPage.sha256 || configPage.bytes !== freshPage.bytes) {
          push('page_digest_mismatch', site.id + ':' + configPage.pageId, 'Configured page digest does not match fresh composition');
        }
      }
      for (const route of site.routes) {
        const page = site.pages.find(entry => entry.pageId === route.pageId);
        if (!page || page.localPath !== route.localPath || page.urlPath !== route.urlPath) {
          push('route_page_binding_mismatch', site.id + ':' + route.pageId, 'Route metadata does not bind to its emitted page');
        }
      }
    }
    for (const file of preview.files) {
      if (/\/Users\/|\\Users\\|\/home\/|C:\\\\/.test(file.content)) push('absolute_path_in_output', file.localPath, 'Output must not contain absolute filesystem paths');
      if (/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i.test(file.content)) {
        push('volatile_uuid_in_output', file.localPath, 'Output must not contain random UUIDs');
      }
      if (file.contentType?.startsWith('text/html')) {
        if (/<script\b/i.test(file.content)) push('script_tag', file.localPath, 'Preview HTML must not contain scripts');
        if (/javascript:/i.test(file.content)) push('javascript_url', file.localPath, 'Preview HTML must not contain javascript URLs');
        if (/<[^>]+\son[a-z]+\s*=/i.test(file.content)) push('inline_event_handler', file.localPath, 'Preview HTML must not contain inline event handlers');
        if (/localhost:\d+|127\.0\.0\.1:\d+/.test(file.content)) push('loopback_url_in_output', file.localPath, 'Preview HTML must not embed loopback URLs');
      }
    }
  }));

  return summarizeArea('deterministicOutput', WS22_REVIEW_AREAS[5].title, checks, {
    previewDigest: preview.previewDigest,
    fileCount: preview.files.length
  });
}

export function evaluateFixtureCoverageArea(preview) {
  const checks = [];

  checks.push(check('industry-fixtures-distinct-and-complete', 'Four editable industry fixtures are distinct, fictional and together render all 35 catalog variants', ({ push }) => {
    const presets = ws18.WS18_INDUSTRY_PRESETS;
    if (presets.length !== 4) push('industry_preset_count_mismatch', 'ws18', 'Expected four industry presets');
    if (canonicalJson(presets.map(entry => entry.id)) !== canonicalJson([...ws18.WS18_INDUSTRY_IDS])) {
      push('industry_preset_ids_mismatch', 'ws18', 'Industry preset order changed');
    }
    const directions = new Set();
    const appearances = new Set();
    const accents = new Set();
    const names = new Set();
    const specDigests = new Set();
    for (const preset of presets) {
      const spec = WS22_FIXTURES.industry[preset.id];
      if (!isPlainObject(spec)) {
        push('industry_fixture_missing', preset.id, 'Industry fixture is missing');
        continue;
      }
      if (spec.version !== 2 || spec.industry !== preset.id) push('industry_fixture_identity_mismatch', preset.id, 'Fixture must be an editable version 2 spec for its industry');
      const validated = ws18.validateWs18Spec(spec);
      if (!validated.ok) push('industry_fixture_invalid', preset.id, validated.formattedErrors?.slice(0, 2).join('; ') ?? 'WS18 validation failed');
      if (!boundedString(preset.visualDirection, 300)) push('industry_direction_missing', preset.id, 'Industry preset requires a documented original visual direction');
      directions.add(preset.visualDirection);
      appearances.add([spec.preset, spec.colorMode, spec.density].join('/'));
      accents.add(spec.branding?.accent);
      names.add(spec.name);
      const digest = ws2.sha256Hex(JSON.stringify(spec));
      specDigests.add(digest);
      if (!Array.isArray(spec.modules) || !spec.modules.some(entry => entry.id === preset.primaryCtaModule)) {
        push('primary_cta_module_missing', preset.id, 'Fixture must include its primary CTA module');
      }
      if (!/cta\.(?:banner|split)/.test(preset.primaryCtaModule ?? '')) push('primary_cta_invalid', preset.id, 'Primary CTA module must be cta.banner or cta.split');
      if (spec.layout !== preset.layout) push('industry_layout_mismatch', preset.id, 'Fixture layout must match preset layout');
      const site = preview.config.sites.find(entry => entry.id === 'industry-' + preset.id);
      if (!site) {
        push('industry_preview_missing', preset.id, 'Industry demo preview is missing');
        continue;
      }
      if (site.layout !== spec.layout) push('preview_layout_mismatch', preset.id, 'Preview layout must match the fixture');
      if (site.usedCatalogVariants.includes(preset.primaryCtaModule) !== true) {
        push('primary_cta_not_rendered', preset.id, 'Primary CTA module must render in the composed demo');
      }
      const homeHtml = preview.files.find(file => file.kind === 'page' && file.siteId === site.id && file.localPath === site.previewRoot + 'index.html')?.content ?? '';
      if (!/<a\b[^>]*\bclass="[^"]*\blo-action\b[^"]*"[^>]*>/.test(homeHtml)) push('accessible_primary_cta_missing', preset.id, 'Home page must render an anchor primary CTA');
    }
    if (directions.size !== presets.length) push('industry_directions_not_distinct', 'ws18', 'Each industry preset requires a distinct visual direction');
    if (appearances.size !== presets.length) push('industry_appearances_not_distinct', 'ws18', 'Each industry preset requires a distinct preset/mode/density combination');
    if (accents.size !== presets.length) push('industry_accents_not_distinct', 'ws18', 'Each industry preset requires a distinct brand accent');
    if (names.size !== presets.length) push('industry_names_not_distinct', 'ws18', 'Each industry demo requires a distinct fictional brand name');
    if (specDigests.size !== presets.length) push('industry_specs_not_distinct', 'ws18', 'Industry specs must be distinct editable documents');
    const layouts = new Set(presets.map(preset => preset.layout));
    if (!layouts.has('single-page') || !layouts.has('multi-page')) push('industry_layout_mix_missing', 'ws18', 'Industry demos must include single-page and multi-page layouts');
    const industrySites = preview.config.sites.filter(site => site.kind === 'industry');
    const union = new Set(industrySites.flatMap(site => site.usedCatalogVariants));
    if (union.size !== 35) push('industry_variant_coverage_mismatch', 'ws18', 'The four industry demos must render all 35 reconciled variants at least once');
    for (const variantId of ws17.WS17_VARIANT_IDS) {
      if (!union.has(variantId)) push('variant_not_demoed', 'ws18', 'Variant is not rendered by any industry demo: ' + variantId);
    }
  }));

  checks.push(check('multi-page-and-single-page-fixtures', 'Multi-page and single-page fixtures cover all seven page types, route validation and module reuse', ({ push }) => {
    const multi = WS22_FIXTURES.site['multi-page-fieldnote'];
    const single = WS22_FIXTURES.site['single-page-signal'];
    if (!isPlainObject(multi) || !isPlainObject(single)) {
      push('site_fixture_missing', 'ws19', 'WS19 bundled fixtures are unavailable');
      return;
    }
    const multiValidation = ws19.validateWs19Spec(multi);
    const singleValidation = ws19.validateWs19Spec(single);
    if (!multiValidation.ok) push('multi_fixture_invalid', 'multi-page-fieldnote', 'Multi-page fixture failed WS19 validation');
    if (!singleValidation.ok) push('single_fixture_invalid', 'single-page-signal', 'Single-page fixture failed WS19 validation');
    const expectedPageTypes = ['home', 'about', 'services', 'service-detail', 'contact', 'blog', 'article-detail'];
    const multiSite = preview.config.sites.find(site => site.id === 'site-multi-page-fieldnote');
    const singleSite = preview.config.sites.find(site => site.id === 'site-single-page-signal');
    if (!multiSite || !singleSite) {
      push('site_preview_missing', 'ws19', 'Bundled site previews are unavailable');
      return;
    }
    const pageTypes = new Set(multiSite.routes.map(route => route.pageType));
    for (const pageType of expectedPageTypes) {
      if (!pageTypes.has(pageType)) push('page_type_not_covered', 'multi-page-fieldnote', 'Missing page type: ' + pageType);
    }
    if (multiSite.pages.length !== 9 || multiSite.routes.length !== 9) push('multi_route_count_mismatch', 'multi-page-fieldnote', 'Expected 9 pages/routes including four collection detail routes');
    if (singleSite.pages.length !== 1 || singleSite.routes.length !== 1 || singleSite.routes[0]?.urlPath !== '/') {
      push('single_route_mismatch', 'site-single-page-signal', 'Single-page fixture must emit only the / route');
    }
    const multiSummary = multiValidation.summary;
    if (!Array.isArray(multiSummary.repeatedModulesOnPage) || !multiSummary.repeatedModulesOnPage.some(entry => entry.count >= 2)) {
      push('module_repeat_on_page_missing', 'multi-page-fieldnote', 'Multi-page fixture must repeat a module twice on one page');
    }
    if (!Array.isArray(multiSummary.repeatedModulesAcrossPages) || multiSummary.repeatedModulesAcrossPages.length === 0) {
      push('module_reuse_across_pages_missing', 'multi-page-fieldnote', 'Multi-page fixture must reuse modules across pages');
    }
    if (multiSummary.collectionRouteCount !== 4) push('collection_route_count_mismatch', 'multi-page-fieldnote', 'Expected two service and two article detail routes');
    const multiRouteCheck = ws19.validateWs19RoutePlan(multiValidation.routePlan, {
      layout: 'multi-page',
      services: multi.collections.services,
      articles: multi.collections.articles
    });
    if (!multiRouteCheck.ok) push('multi_route_plan_invalid', 'multi-page-fieldnote', 'Multi-page route plan failed validation');
    const singleRouteCheck = ws19.validateWs19RoutePlan(singleValidation.routePlan, {
      layout: 'single-page',
      services: single.collections.services,
      articles: single.collections.articles
    });
    if (!singleRouteCheck.ok) push('single_route_plan_invalid', 'single-page-signal', 'Single-page route plan failed validation');
    if (singleValidation.summary.generatedBreadcrumbCount !== 0) push('single_breadcrumbs_emitted', 'single-page-signal', 'Single-page fixture must not emit breadcrumbs');
    const multiRoutePaths = multiSite.routes.map(route => route.urlPath);
    if (new Set(multiRoutePaths).size !== multiRoutePaths.length) push('duplicate_route_url', 'multi-page-fieldnote', 'Routes must have unique URL paths');
    for (const page of multiSite.pages) {
      const trail = preview.files.find(file => file.kind === 'page' && file.siteId === multiSite.id && file.localPath === multiSite.previewRoot + page.localPath)?.content ?? '';
      if (/^\/$/.test(page.urlPath) && /<nav[^>]*aria-label="Breadcrumb"/i.test(trail)) {
        push('home_breadcrumb_present', 'multi-page-fieldnote', 'Home route must not render a breadcrumb trail');
      }
    }
  }));

  checks.push(check('fixture-files-module-cases-and-links', 'Fixture files, 70 module cases and rendered internal links are complete and deterministic', ({ push }) => {
    const cases = WS22_FIXTURES.ws17Fixtures?.cases ?? [];
    if (cases.length !== 70) push('ws17_fixture_case_count_mismatch', WS22_FIXTURE_PATHS.ws17Fixtures, 'Expected 70 WS17 fixture cases');
    const byVariant = new Map();
    for (const entry of cases) {
      if (!byVariant.has(entry.moduleId)) byVariant.set(entry.moduleId, []);
      byVariant.get(entry.moduleId).push(entry.preset);
    }
    for (const variantId of ws17.WS17_VARIANT_IDS) {
      const presets = (byVariant.get(variantId) ?? []).sort();
      if (canonicalJson(presets) !== canonicalJson(['fieldnote', 'signal'])) {
        push('variant_fixture_cases_missing', WS22_FIXTURE_PATHS.ws17Fixtures, 'Variant requires both preset fixture cases: ' + variantId);
      }
    }
    for (const [id, fixture] of [...Object.entries(WS22_FIXTURES.industry), ...Object.entries(WS22_FIXTURES.site)]) {
      if (!isPlainObject(fixture)) push('fixture_missing', id, 'Fixture is missing');
    }
    for (const site of preview.config.sites) {
      const expectedFixture = site.kind === 'industry'
        ? WS22_FIXTURE_PATHS.industry[site.id.replace(/^industry-/, '')]
        : WS22_FIXTURE_PATHS.site[site.id.replace(/^site-/, '')];
      if (!boundedString(site.fixturePath, 200) || site.fixturePath !== expectedFixture) {
        push('fixture_path_mismatch', site.id, 'Preview config must pin each example fixture path');
      }
    }
    const modulePaths = new Set(preview.files.filter(file => file.kind === 'module-preview').map(file => file.localPath));
    for (const variant of preview.catalog.variants) {
      for (const fixtureCase of variant.fixture.cases) {
        if (!modulePaths.has(fixtureCase.previewPath)) push('module_preview_missing', fixtureCase.previewPath, 'Module fixture preview file is missing');
      }
    }
    const htmlFiles = preview.files.filter(file => file.contentType?.startsWith('text/html'));
    let linkCount = 0;
    for (const file of htmlFiles) {
      for (const match of file.content.matchAll(/\bhref="([^"]*)"/g)) {
        const raw = match[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
        if (raw.startsWith('mailto:')) {
          if (!raw.slice('mailto:'.length).endsWith('.example')) push('non_reserved_mailto', file.localPath, 'Mailto destination must use .example');
          continue;
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) push('scheme_href', file.localPath, 'Unexpected scheme href: ' + raw);
        linkCount += 1;
      }
    }
    if (linkCount === 0) push('no_internal_links_found', 'preview', 'Expected rendered internal navigation links');
    if (preview.summary.siteCount !== 6 || preview.summary.pageCount !== 23 || preview.summary.routeCount !== 23) {
      push('preview_summary_count_mismatch', 'preview.summary', 'Expected six examples with 23 pages/routes');
    }
    if (preview.summary.siteIds?.length !== 6 || preview.summary.siteIds.some(id => !preview.config.sites.some(site => site.id === id))) {
      push('preview_summary_site_mismatch', 'preview.summary.siteIds', 'Preview summary must list all six bundled sites');
    }
  }));

  return summarizeArea('fixtureCoverage', WS22_REVIEW_AREAS[6].title, checks, {
    industryPresetCount: ws18.WS18_INDUSTRY_PRESETS.length,
    bundledFixtureCount: Object.keys(WS22_FIXTURES.industry).length + Object.keys(WS22_FIXTURES.site).length
  });
}

export function evaluateWs21Gate(snapshot, matrix) {
  const evidence = snapshot?.ws22?.ws21Evidence;
  const report = evidence?.browserReport;
  const review = evidence?.visualReview;
  const findings = [];
  const push = (code, path, message) => findings.push(makeError({ code, path, message }));
  let reportValidation = null;
  let reviewValidation = null;
  let acceptance = null;
  if (!isPlainObject(evidence) || !isPlainObject(report) || !isPlainObject(review)) {
    push('ws21_evidence_missing', 'snapshot.ws22.ws21Evidence', 'Committed WS21 browser report and visual review are required');
  } else {
    reportValidation = ws21.validateWs21BrowserReport(report, {
      expectedCatalogRevision: matrix.catalogRevision,
      expectedMatrixDigest: matrix.matrixDigest
    });
    reviewValidation = ws21.validateWs21VisualReview(review, {
      report,
      expectedCatalogRevision: matrix.catalogRevision,
      expectedMatrixDigest: matrix.matrixDigest
    });
    if (!reportValidation.ok) push('ws21_browser_report_invalid', 'browser-report.json', reportValidation.formattedErrors.slice(0, 2).join('; '));
    if (!reviewValidation.ok) push('ws21_visual_review_invalid', 'visual-review.json', reviewValidation.formattedErrors.slice(0, 2).join('; '));
    if (reviewValidation.status !== 'accepted') push('ws21_visual_review_blocked', 'visual-review.json', 'Independent visual review is not accepted');
    acceptance = ws21.evaluateWs21Acceptance({
      matrix,
      report,
      review,
      reportValidation,
      reviewValidation
    });
    if (!acceptance.ok || acceptance.acceptedStatus !== 'accepted' || acceptance.blockerCount !== 0) {
      push('ws21_acceptance_blocked', 'ws21.acceptance', 'WS21 acceptance gate is blocked: ' + (acceptance.blockers?.[0]?.code ?? 'unknown'));
    }
    if (canonicalJson(acceptance.acceptedCatalogRevision) !== canonicalJson(matrix.catalogRevision)) {
      push('ws21_revision_mismatch', 'ws21.acceptance.acceptedCatalogRevision', 'WS21 accepted catalog revision does not equal the live measured revision');
    }
    if (report.auditCount !== 282 || report.passedAudits !== 282 || report.failedAudits !== 0) {
      push('ws21_audit_coverage_mismatch', 'browser-report.json', 'Expected all 282 WS21 browser audits to pass');
    }
    if (report.accessibility?.violationCount !== 0 || report.accessibility?.certificationClaim !== false) {
      push('ws21_accessibility_claim_mismatch', 'browser-report.json', 'Accessibility evidence must record zero violations and no certification claim');
    }
  }
  const gate = {
    ok: findings.length === 0,
    acceptedStatus: findings.length === 0 ? 'accepted' : 'blocked',
    acceptedCatalogRevision: findings.length === 0 ? matrix.catalogRevision : null,
    measuredCatalogRevision: matrix.catalogRevision,
    blockerCount: findings.length,
    blockers: findings.map(entry => ({ code: entry.code, path: entry.path, message: entry.message }))
  };
  const checks = [
    check('ws21-evidence-validation', 'Committed WS21 browser report and visual review validate against the live catalog revision and matrix digest', ({ push: reportPush }) => {
      if (!isPlainObject(evidence)) {
        reportPush('ws21_evidence_missing', 'snapshot.ws22.ws21Evidence', 'Committed WS21 browser report and visual review are required');
        return;
      }
      if (!reportValidation.ok) reportPush('ws21_browser_report_invalid', 'browser-report.json', reportValidation.formattedErrors.slice(0, 2).join('; '));
      if (!reviewValidation.ok) reportPush('ws21_visual_review_invalid', 'visual-review.json', reviewValidation.formattedErrors.slice(0, 2).join('; '));
    }),
    check('ws21-accepted-exact-revision', 'WS21 acceptance gate is accepted at the exact live catalog revision', ({ push: gatePush }) => {
      if (!acceptance || !acceptance.ok || acceptance.acceptedStatus !== 'accepted' || acceptance.blockerCount !== 0) {
        gatePush('ws21_acceptance_blocked', 'ws21.acceptance', 'WS21 acceptance gate is not accepted');
      } else if (canonicalJson(acceptance.acceptedCatalogRevision) !== canonicalJson(matrix.catalogRevision)) {
        gatePush('ws21_revision_mismatch', 'ws21.acceptance.acceptedCatalogRevision', 'Accepted catalog revision differs from the live measured revision');
      }
      if (!isPlainObject(report) || report.auditCount !== 282 || report.passedAudits !== 282 || report.failedAudits !== 0) {
        gatePush('ws21_audit_coverage_mismatch', 'browser-report.json', 'Expected all 282 WS21 audits to pass');
      }
      if (!isPlainObject(report) || report.accessibility?.violationCount !== 0 || report.accessibility?.certificationClaim !== false) {
        gatePush('ws21_accessibility_claim_mismatch', 'browser-report.json', 'Accessibility evidence must record zero violations and no certification claim');
      }
    })
  ];
  const area = summarizeArea('visualAccessibilityGate', WS22_REVIEW_AREAS[7].title, checks, { gate });
  return { area, gate };
}

export function evaluatePerformanceArea(performanceValidation) {
  const checks = [
    check('performance-evidence-valid', 'Performance evidence matches recorded mobile Lighthouse conditions, live page digests and recomputed metrics', ({ push }) => {
      if (!performanceValidation.ok) {
        for (const error of performanceValidation.errors.slice(0, 12)) {
          push(error.code, error.path, error.message);
        }
      }
    }),
    check('performance-targets-met', 'Representative landing pages meet Lighthouse >= 90, LCP <= 2500 ms and CLS <= 0.1 or record explicit exceptions', ({ push }) => {
      if (!performanceValidation.ok) return;
      if (performanceValidation.targetMet) return;
      for (const exception of performanceValidation.exceptions ?? []) {
        push(exception.metric === 'measurement' ? 'performance_unmeasured' : 'performance_target_exception',
          exception.pageId + '.' + exception.metric,
          exception.metric === 'measurement'
            ? 'Landing page was not measured: ' + exception.reason
            : 'Measured ' + exception.measured + ' misses target ' + exception.operator + ' ' + exception.threshold);
      }
    })
  ];
  return summarizeArea('performance', WS22_REVIEW_AREAS[8].title, checks, {
    targetMet: performanceValidation.targetMet === true,
    performanceDigest: performanceValidation.performanceDigest
  });
}

function summarizeReview(areas) {
  const areaList = WS22_REVIEW_AREA_IDS.map(id => areas[id]);
  const failedCheckIds = [];
  let checkCount = 0;
  let failedChecks = 0;
  for (const area of areaList) {
    for (const entry of area.checks) {
      checkCount += 1;
      if (!entry.ok) {
        failedChecks += 1;
        failedCheckIds.push(area.id + '.' + entry.id);
      }
    }
  }
  const passedAreas = areaList.filter(area => area.ok).length;
  return freezeDeep({
    ok: failedChecks === 0 && passedAreas === areaList.length,
    areaCount: areaList.length,
    passedAreas,
    failedAreas: areaList.length - passedAreas,
    checkCount,
    passedChecks: checkCount - failedChecks,
    failedChecks,
    failedCheckIds
  });
}

export function computeWs22ReviewDigest(review) {
  return digestText(canonicalJson({
    schema: review?.schema ?? null,
    version: review?.version ?? null,
    notice: review?.notice ?? null,
    reviewer: review?.reviewer ?? null,
    catalogRevision: review?.catalogRevision ?? null,
    matrixDigest: review?.matrixDigest ?? null,
    ws21Gate: review?.ws21Gate ?? null,
    performance: review?.performance ?? null,
    areas: review?.areas ?? null,
    summary: review?.summary ?? null
  }));
}

export function buildWs22Review(options) {
  const opts = checkOptions(options, 'buildWs22Review', ['snapshot', 'performanceReport']);
  const snapshot = opts.snapshot;
  const performanceReport = opts.performanceReport;
  if (!isPlainObject(snapshot)) throw new TypeError('buildWs22Review requires a collected snapshot object');
  const preview = ws20.composeWs20Preview();
  const matrix = ws21.buildWs21Matrix();
  const liveRegistry = ws20.buildWs20Registry({ catalog: preview.catalog });
  const landingPages = buildWs22LandingPages(preview);
  const performanceValidation = validateWs22PerformanceReport(performanceReport, {
    expectedCatalogRevision: matrix.catalogRevision,
    expectedMatrixDigest: matrix.matrixDigest,
    expectedLandingPages: landingPages
  });
  const ws21Result = evaluateWs21Gate(snapshot, matrix);
  const registry = evaluateRegistryArea(snapshot, preview);
  const dependencyLoading = evaluateDependencyArea(snapshot, preview, liveRegistry);
  const licenseProvenance = evaluateLicenseProvenanceArea(snapshot, preview);
  const themeIsolation = evaluateThemeIsolationArea(preview);
  const repeatability = evaluateRepeatabilityArea(snapshot, preview);
  const deterministicOutput = evaluateDeterministicOutputArea(snapshot, preview, liveRegistry);
  const fixtureCoverage = evaluateFixtureCoverageArea(preview);
  const visualAccessibilityGate = ws21Result.area;
  const performance = evaluatePerformanceArea(performanceValidation);
  const areas = {
    registry,
    dependencyLoading,
    licenseProvenance,
    themeIsolation,
    repeatability,
    deterministicOutput,
    fixtureCoverage,
    visualAccessibilityGate,
    performance
  };
  const summary = summarizeReview(areas);
  const performanceSummary = {
    ok: performanceValidation.ok && performanceValidation.targetMet === true,
    validationOk: performanceValidation.ok,
    targetMet: performanceValidation.targetMet === true,
    performanceDigest: performanceValidation.performanceDigest ?? null,
    summary: performanceValidation.summary ?? null,
    exceptions: performanceValidation.exceptions ?? []
  };
  const body = {
    schema: WS22_REVIEW_SCHEMA,
    version: WS22_REVIEW_VERSION,
    ok: summary.ok,
    notice: WS22_NOTICE,
    reviewer: WS22_REVIEWER,
    catalogRevision: matrix.catalogRevision,
    matrixDigest: matrix.matrixDigest,
    ws21Gate: ws21Result.gate,
    performance: performanceSummary,
    areas,
    summary
  };
  body.reviewDigest = computeWs22ReviewDigest(body);
  return freezeDeep(body);
}

function validateReviewCatalogRevision(revision, errors) {
  if (!isPlainObject(revision)) {
    errors.push(makeError({ code: 'missing_catalog_revision', path: 'catalogRevision', message: 'Review must pin the measured catalog revision' }));
    return;
  }
  for (const key of ['ws17RegistryDigest', 'ws17CatalogDigest', 'ws20CatalogDigest', 'ws20ConfigDigest', 'ws20RegistryDigest', 'ws20PreviewDigest']) {
    if (!isHex64(revision[key])) errors.push(makeError({ code: 'invalid_catalog_digest', path: 'catalogRevision.' + key, message: key + ' must be a 64-character digest' }));
  }
  if (revision.variantCount !== 35 || revision.familyCount !== 18) {
    errors.push(makeError({ code: 'catalog_revision_count_mismatch', path: 'catalogRevision', message: 'Catalog revision must record 35 variants / 18 families' }));
  }
  const expectedSites = ['industry-nonprofit', 'industry-home-services', 'industry-wellness-creator', 'industry-professional-services', 'site-multi-page-fieldnote', 'site-single-page-signal'];
  if (canonicalJson(revision.bundledSiteIds) !== canonicalJson(expectedSites)) {
    errors.push(makeError({ code: 'catalog_revision_sites_mismatch', path: 'catalogRevision.bundledSiteIds', message: 'Catalog revision must pin the six bundled examples' }));
  }
  if (canonicalJson(revision.deviceWidths?.map(entry => entry?.width)) !== canonicalJson([375, 768, 1440])) {
    errors.push(makeError({ code: 'catalog_revision_device_widths', path: 'catalogRevision.deviceWidths', message: 'Catalog revision must preserve 375/768/1440 widths' }));
  }
  if (!isPlainObject(revision.breakpoints)) {
    errors.push(makeError({ code: 'catalog_revision_breakpoints', path: 'catalogRevision.breakpoints', message: 'Catalog revision requires breakpoints' }));
  }
}

function validateReviewSummary(summary, areas, errors) {
  const computed = summarizeReview(areas);
  if (!isPlainObject(summary) || canonicalJson(summary) !== canonicalJson(computed)) {
    errors.push(makeError({ code: 'review_summary_mismatch', path: 'summary', message: 'Review summary must be recomputed from area checks' }));
  }
  return computed;
}

function validateReviewPerformance(performance, options, errors) {
  if (!isPlainObject(performance)) {
    errors.push(makeError({ code: 'missing_review_performance', path: 'performance', message: 'Review requires the performance summary' }));
    return null;
  }
  if (!isHex64(performance.performanceDigest)) {
    errors.push(makeError({ code: 'invalid_review_performance_digest', path: 'performance.performanceDigest', message: 'Review performance digest must be a 64-character digest' }));
  }
  if (typeof performance.validationOk !== 'boolean' || typeof performance.targetMet !== 'boolean' || typeof performance.ok !== 'boolean') {
    errors.push(makeError({ code: 'invalid_review_performance_flags', path: 'performance', message: 'Review performance flags must be booleans' }));
    return null;
  }
  if (performance.ok !== (performance.validationOk && performance.targetMet)) {
    errors.push(makeError({ code: 'review_performance_ok_mismatch', path: 'performance.ok', message: 'Performance ok must be validationOk and targetMet' }));
  }
  const summary = performance.summary;
  if (!isPlainObject(summary) ||
    summary.pageCount !== 6 ||
    summary.passCount + summary.exceptionCount + summary.unmeasuredCount !== summary.pageCount) {
    errors.push(makeError({ code: 'review_performance_summary_invalid', path: 'performance.summary', message: 'Performance summary must account for six landing pages' }));
  } else {
    const targetMet = summary.passCount === summary.pageCount && summary.exceptionCount === 0 && summary.unmeasuredCount === 0;
    if (summary.targetMet !== targetMet || summary.status !== (targetMet ? 'target-met' : 'exceptions-recorded')) {
      errors.push(makeError({ code: 'review_performance_summary_mismatch', path: 'performance.summary', message: 'Performance summary target state is inconsistent' }));
    }
    if (performance.targetMet !== targetMet) {
      errors.push(makeError({ code: 'review_performance_target_mismatch', path: 'performance.targetMet', message: 'Performance targetMet must match the summary' }));
    }
  }
  if (!Array.isArray(performance.exceptions)) {
    errors.push(makeError({ code: 'missing_review_performance_exceptions', path: 'performance.exceptions', message: 'Performance summary requires an exceptions array' }));
  } else if (performance.validationOk && performance.targetMet && performance.exceptions.length !== 0) {
    errors.push(makeError({ code: 'review_performance_exceptions_mismatch', path: 'performance.exceptions', message: 'A target-met review must not list exceptions' }));
  } else if (performance.validationOk && !performance.targetMet && performance.exceptions.length === 0) {
    errors.push(makeError({ code: 'review_performance_exceptions_missing', path: 'performance.exceptions', message: 'A non-target review must record exceptions' }));
  }
  const report = options.performanceReport;
  if (report !== undefined) {
    const validation = validateWs22PerformanceReport(report, {
      expectedCatalogRevision: options.reviewCatalogRevision
    });
    if (!validation.ok) {
      errors.push(makeError({ code: 'review_performance_report_invalid', path: 'performanceReport', message: validation.formattedErrors.slice(0, 2).join('; ') }));
    }
    if (validation.ok) {
      if (validation.performanceDigest !== performance.performanceDigest) {
        errors.push(makeError({ code: 'review_performance_digest_mismatch', path: 'performance.performanceDigest', message: 'Review performance digest does not match the performance report' }));
      }
      if (validation.targetMet !== performance.targetMet || validation.ok !== performance.validationOk) {
        errors.push(makeError({ code: 'review_performance_state_mismatch', path: 'performance', message: 'Review performance state does not match the performance report' }));
      }
      if (canonicalJson(validation.summary) !== canonicalJson(performance.summary)) {
        errors.push(makeError({ code: 'review_performance_summary_mismatch', path: 'performance.summary', message: 'Review performance summary does not match the performance report' }));
      }
      if (canonicalJson(validation.exceptions) !== canonicalJson(performance.exceptions)) {
        errors.push(makeError({ code: 'review_performance_exceptions_mismatch', path: 'performance.exceptions', message: 'Review performance exceptions do not match the performance report' }));
      }
    }
  }
  return performance;
}

export function validateWs22ReviewReport(review, options) {
  const opts = checkOptions(options, 'validateWs22ReviewReport', [
    'expectedCatalogRevision', 'expectedMatrixDigest', 'performanceReport'
  ]);
  const errors = [];
  if (!isPlainObject(review)) {
    return finalizeValidation([makeError({ code: 'invalid_review_report', path: 'review', message: 'Review report must be an object' })]);
  }
  if (review.schema !== WS22_REVIEW_SCHEMA) errors.push(makeError({ code: 'invalid_review_schema', path: 'schema', message: 'Invalid WS22 review report schema' }));
  if (review.version !== WS22_REVIEW_VERSION) errors.push(makeError({ code: 'invalid_review_version', path: 'version', message: 'Unsupported WS22 review report version' }));
  if (!boundedString(review.notice, 600)) errors.push(makeError({ code: 'missing_notice', path: 'notice', message: 'Review must carry the WS22 notice' }));
  const reviewer = review.reviewer;
  if (!isPlainObject(reviewer) || reviewer.independent !== true ||
    !boundedString(reviewer.identity, 160) || reviewer.identity === 'implementer' ||
    !boundedString(reviewer.role, 120) || reviewer.role === 'implementer' ||
    !Array.isArray(reviewer.capabilities) || !boundedString(reviewer.scope, 600) ||
    !WS22_REVIEWER.capabilities.every(capability => reviewer.capabilities.includes(capability))) {
    errors.push(makeError({ code: 'invalid_independent_reviewer', path: 'reviewer', message: 'Review requires the independent read-only reviewer identity and capabilities' }));
  }
  validateReviewCatalogRevision(review.catalogRevision, errors);
  if (!isHex16(review.matrixDigest)) errors.push(makeError({ code: 'invalid_matrix_digest', path: 'matrixDigest', message: 'Review requires the measured WS21 matrix digest' }));
  if (opts.expectedCatalogRevision !== undefined && isPlainObject(opts.expectedCatalogRevision)) {
    for (const key of Object.keys(opts.expectedCatalogRevision)) {
      if (canonicalJson(review.catalogRevision?.[key]) !== canonicalJson(opts.expectedCatalogRevision[key])) {
        errors.push(makeError({ code: 'stale_catalog_revision', path: 'catalogRevision.' + key, message: 'Review catalog revision does not match the expected measured revision' }));
      }
    }
  }
  if (opts.expectedMatrixDigest !== undefined && review.matrixDigest !== opts.expectedMatrixDigest) {
    errors.push(makeError({ code: 'stale_matrix_digest', path: 'matrixDigest', message: 'Review matrix digest is stale' }));
  }
  const gate = review.ws21Gate;
  if (!isPlainObject(gate) || typeof gate.ok !== 'boolean' || !['accepted', 'blocked'].includes(gate.acceptedStatus) ||
    !Number.isInteger(gate.blockerCount) || !Array.isArray(gate.blockers) || gate.blockerCount !== gate.blockers.length) {
    errors.push(makeError({ code: 'invalid_ws21_gate', path: 'ws21Gate', message: 'Review requires the WS21 acceptance gate result' }));
  } else {
    if (canonicalJson(gate.measuredCatalogRevision) !== canonicalJson(review.catalogRevision)) {
      errors.push(makeError({ code: 'ws21_measured_revision_mismatch', path: 'ws21Gate.measuredCatalogRevision', message: 'WS21 measured revision must equal the review catalog revision' }));
    }
    if (gate.ok) {
      if (gate.acceptedStatus !== 'accepted' || gate.blockerCount !== 0 || gate.blockers.length !== 0 ||
        canonicalJson(gate.acceptedCatalogRevision) !== canonicalJson(review.catalogRevision)) {
        errors.push(makeError({ code: 'ws21_gate_mismatch', path: 'ws21Gate', message: 'Accepted WS21 gate must pin the exact review catalog revision with zero blockers' }));
      }
    } else if (gate.acceptedStatus !== 'blocked' || gate.acceptedCatalogRevision !== null || gate.blockerCount === 0) {
      errors.push(makeError({ code: 'ws21_gate_mismatch', path: 'ws21Gate', message: 'Blocked WS21 gate must be blocked, have blockers and accept no revision' }));
    }
  }
  const performance = validateReviewPerformance(review.performance, {
    ...opts,
    reviewCatalogRevision: review.catalogRevision
  }, errors);
  if (!isPlainObject(review.areas) || !WS22_REVIEW_AREA_IDS.every(id => isPlainObject(review.areas[id])) ||
    Object.keys(review.areas).length !== WS22_REVIEW_AREA_IDS.length) {
    errors.push(makeError({ code: 'missing_review_areas', path: 'areas', message: 'Review must contain exactly the nine required area reports' }));
  } else {
    for (const areaId of WS22_REVIEW_AREA_IDS) {
      const area = review.areas[areaId];
      const definition = WS22_REVIEW_AREAS.find(entry => entry.id === areaId);
      const path = 'areas.' + areaId;
      if (area.id !== areaId || area.title !== definition.title) {
        errors.push(makeError({ code: 'review_area_identity_mismatch', path, message: 'Area identity/title must match the WS22 contract' }));
      }
      if (!Array.isArray(area.checks) || area.checks.length === 0) {
        errors.push(makeError({ code: 'missing_area_checks', path: path + '.checks', message: 'Area requires at least one check' }));
        continue;
      }
      const seenCheckIds = new Set();
      let passed = 0;
      for (let index = 0; index < area.checks.length; index += 1) {
        const entry = area.checks[index];
        const checkPath = path + '.checks[' + index + ']';
        if (!isPlainObject(entry) || !boundedString(entry.id, 120) || !boundedString(entry.title, 300) ||
          typeof entry.ok !== 'boolean' || !Array.isArray(entry.findings)) {
          errors.push(makeError({ code: 'invalid_area_check', path: checkPath, message: 'Area check requires id, title, ok and findings' }));
          continue;
        }
        if (seenCheckIds.has(entry.id)) errors.push(makeError({ code: 'duplicate_area_check', path: checkPath, message: 'Duplicate check id: ' + entry.id }));
        seenCheckIds.add(entry.id);
        for (const finding of entry.findings) {
          if (!isPlainObject(finding) || !boundedString(finding.code, 120) || typeof finding.path !== 'string' ||
            !boundedString(finding.message, 600)) {
            errors.push(makeError({ code: 'invalid_area_finding', path: checkPath, message: 'Finding requires code, path and bounded message' }));
          }
        }
        if (entry.ok !== (entry.findings.length === 0)) {
          errors.push(makeError({ code: 'area_check_ok_mismatch', path: checkPath, message: 'Check ok flag must equal an empty findings list' }));
        }
        if (entry.ok) passed += 1;
      }
      const failed = area.checks.length - passed;
      if (area.checkCount !== area.checks.length || area.passed !== passed || area.failed !== failed || area.ok !== (failed === 0)) {
        errors.push(makeError({ code: 'area_summary_mismatch', path, message: 'Area counts/ok must be recomputed from its checks' }));
      }
    }
    const computedSummary = validateReviewSummary(review.summary, review.areas, errors);
    if (review.ok !== computedSummary.ok) {
      errors.push(makeError({ code: 'review_ok_mismatch', path: 'ok', message: 'Review ok flag must equal the recomputed summary state' }));
    }
    if (isPlainObject(performance) && isPlainObject(review.areas.performance) && review.areas.performance.ok !== performance.ok) {
      errors.push(makeError({ code: 'performance_area_mismatch', path: 'areas.performance.ok', message: 'Performance area ok must equal the performance summary state' }));
    }
    if (isPlainObject(gate) && isPlainObject(review.areas.visualAccessibilityGate) && review.areas.visualAccessibilityGate.ok !== gate.ok) {
      errors.push(makeError({ code: 'ws21_area_mismatch', path: 'areas.visualAccessibilityGate.ok', message: 'WS21 gate area ok must equal the gate state' }));
    }
  }
  const expectedDigest = computeWs22ReviewDigest(review);
  if (!isHex64(review.reviewDigest)) {
    errors.push(makeError({ code: 'missing_review_digest', path: 'reviewDigest', message: 'Review requires a 64-character reviewDigest' }));
  } else if (review.reviewDigest !== expectedDigest) {
    errors.push(makeError({ code: 'review_digest_mismatch', path: 'reviewDigest', message: 'Review digest does not match its content' }));
  }
  if (JSON.stringify(review).includes('scopeKey')) {
    errors.push(makeError({ code: 'scope_key_leak', path: 'review', message: 'Review must not contain scopeKey' }));
  }
  return finalizeValidation(errors, {
    ok: errors.length === 0,
    reviewDigest: typeof review.reviewDigest === 'string' ? review.reviewDigest : null,
    summary: review.summary ?? null
  });
}

export function formatWs22ReviewSummary(review) {
  const lines = [];
  lines.push('WS22 independent integration review ' + (review.ok ? 'PASS' : 'FAIL'));
  for (const areaId of WS22_REVIEW_AREA_IDS) {
    const area = review.areas?.[areaId];
    if (!area) continue;
    lines.push('- ' + areaId + ': ' + (area.ok ? 'PASS' : 'FAIL') + ' (' + area.passed + '/' + area.checkCount + ')');
  }
  lines.push('checks: ' + review.summary?.passedChecks + '/' + review.summary?.checkCount +
    ' · catalog: ' + review.catalogRevision?.ws20PreviewDigest?.slice(0, 16) +
    ' · matrix: ' + review.matrixDigest);
  lines.push('WS21 gate: ' + review.ws21Gate?.acceptedStatus +
    ' · performance: ' + (review.performance?.targetMet ? 'target-met' : 'exceptions-recorded') +
    ' · review digest: ' + review.reviewDigest);
  lines.push(WS22_NOTICE);
  return lines.join('\n');
}

export { findFinding };
