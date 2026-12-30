// WS3-DEFINE verification.
//
// Checks typed props, manifest/version/dependencies, deterministic IDs/static
// routing, shell slots, asset rights/status, escaping/URL validation, safety
// against arbitrary HTML/JS/classes/secrets, render/export contracts, module
// fixture format, CI gates, package scopes and owner review plan digest against
// the real repository. No provider call, no route, no shared-file mutation.
//
// Run: node --test tests/ws3-define-check.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws3define from '../src/ws3-define/index.mjs';
import {
  CONTRACT_VERSION,
  CONTRACT_DATE,
  HUB_ISSUE,
  WORK_THREAD,
  STATUS,
  SCOPE,
  PROJECT_BOUNDARIES,
  CI_GATE_COMMANDS,
  CI_GATE_POLICY,
  MODULE_FIXTURE_FORMAT,
  PACKAGE_SCOPES,
  OWNER_REVIEW_CONTRACT,
  SAFETY_CONTRACT,
  REVIEW_CHECKLIST,
  PROP_CONTRACT_VERSION,
  PROP_TYPES,
  MODULE_PROP_SCHEMAS,
  MODULE_PROP_SCHEMA_IDS,
  PROP_SCHEMA_IDS,
  findPropSchema,
  validateModuleProps,
  resolveModuleProps,
  validateSpecTypedProps,
  DESIGN_MANIFEST_SCHEMA,
  DESIGN_MANIFEST_VERSION,
  MODULE_MANIFEST_VERSION,
  DESIGN_RENDERER_ID,
  DESIGN_RENDERER_VERSION,
  MODULE_MANIFESTS,
  MODULE_MANIFEST_INDEX,
  DESIGN_DEPENDENCIES,
  DESIGN_MANIFEST,
  buildDesignManifest,
  designManifestDigest,
  validateDesignManifest,
  checkSpecDependencies,
  SHELL_SLOTS_SCHEMA,
  SHELL_SLOTS_VERSION,
  SLOT_PLAN_SCHEMA,
  SLOT_PLAN_VERSION,
  CONTENT_SLOT_PATTERN,
  SHELL_SLOTS,
  anchorIdForInstance,
  fragmentForInstance,
  buildSlotPlan,
  planShellSlots,
  validateSlotPlan,
  ASSET_CONTRACT_SCHEMA,
  ASSET_CONTRACT_VERSION,
  ASSET_RIGHTS_CONTRACT,
  validateAssetRecord,
  validateAssetSet,
  admitAssets,
  assetRecordDigest,
  assetSetDigest,
  normalizeText,
  escapeHtml,
  SECRET_PATTERNS,
  scanSecrets,
  validateNoSecrets,
  validateSafeText,
  validateEmailAddress,
  URL_KINDS,
  TURNSTILE_SCRIPT_URL,
  FORM_SITEKEY_PATTERN,
  validateUrl,
  validateContactFormAttachment,
  ALLOWED_CLASSES,
  validateClassTokens,
  ALLOWED_HTML_TAGS,
  TURNSTILE_SCRIPT_TAG,
  utf8ByteLength,
  validateRenderedHtml,
  SAFETY_CONSTANTS,
  RENDER_PLAN_SCHEMA,
  RENDER_PLAN_VERSION,
  RENDER_RESULT_SCHEMA,
  RENDER_RESULT_VERSION,
  EXPORT_MANIFEST_SCHEMA,
  EXPORT_MANIFEST_VERSION,
  MAX_PAGE_HTML_BYTES,
  EXPORT_NOTICE,
  RENDER_CONTRACT,
  EXPORT_CONTRACT,
  exportPathsForLayout,
  toLocalExportPath,
  computeApprovalDigest,
  computeRenderPlanDigest,
  buildRenderPlan,
  validateRenderPlan,
  validateRenderResult,
  buildExportManifest,
  validateExportManifest,
  MODULE_FIXTURE_SCHEMA,
  MODULE_FIXTURE_VERSION,
  MODULE_FIXTURE_METADATA,
  validateModuleFixtureCase,
  validateModuleFixtureSet,
  moduleFixtureSetDigest,
  PLAN_DESCRIPTOR_SCHEMA,
  PLAN_DESCRIPTOR_VERSION,
  buildPlanDescriptor,
  computePlanDigest,
  computeContractDigests,
  verifyOwnerReview
} from '../src/ws3-define/index.mjs';
import {
  PRESETS,
  PRESET_IDS,
  MODULE_IDS,
  MODULE_VARIANT_INDEX,
  COLOR_MODES,
  DENSITY_MODES,
  PAGE_IDS,
  ROUTES,
  ROUTE_RULES,
  ASSET_RULES,
  canonicalJson,
  sha256Hex,
  deriveInstanceId,
  validateSiteSpecV2,
  resolveTokens
} from '../src/ws2-define/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DIR = 'tests/fixtures/ws3-define';
const text = path => readFileSync(join(ROOT, path), 'utf8');
const json = path => JSON.parse(text(path));
const clone = value => JSON.parse(JSON.stringify(value));
const nodeSha256 = value => createHash('sha256').update(value, 'utf8').digest('hex');
const codes = result => result.errors.map(entry => entry.code);
const hasCode = (result, code) => codes(result).includes(code);

const fieldnoteSpec = json('tests/fixtures/ws2-define/site-spec-v2.fieldnote.json');
const signalSpec = json('tests/fixtures/ws2-define/site-spec-v2.signal.json');
const legacySpec = json('tests/fixtures/ws2-define/site-spec-legacy.json');
const scopeFixture = json('tests/fixtures/ws2-define/scope-ids.json');
const moduleFixtures = json(FIXTURE_DIR + '/module-fixtures.json');
const assetFixture = json(FIXTURE_DIR + '/asset-records.json');
const renderPlansFixture = json(FIXTURE_DIR + '/render-plans.json');
const contractSnapshot = json(FIXTURE_DIR + '/contract-snapshot.json');
const sampleHtml = text(FIXTURE_DIR + '/rendered-contract-sample.html');
const formSampleHtml = text(FIXTURE_DIR + '/rendered-contract-form-sample.html');
const doc = text('docs/contracts/WS3-DEFINE.md');
const packageJson = json('package.json');
const workflow = text('.github/workflows/test.yml');
const REQUIRED_FIXTURES = [
  'module-fixtures.json',
  'render-plans.json',
  'asset-records.json',
  'rendered-contract-sample.html',
  'rendered-contract-form-sample.html',
  'contract-snapshot.json'
];
const contactFormAttachment = { workerUrl: 'https://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' };
const withFormSpec = clone(fieldnoteSpec);
withFormSpec.modules = withFormSpec.modules.map(entry => entry.id === 'contact.direct' ? { id: 'contact.form' } : entry);

function expectRefusal(result, code, label = '') {
  assert.equal(result.ok, false, label + ' should be refused' + (code ? ' with ' + code : ''));
  if (code) {
    assert.ok(hasCode(result, code), label + ' expected code ' + code + ', got ' + codes(result).join(', '));
  }
}

function sampleRenderResult(spec, html, scopeKey, contactForm) {
  const plan = buildRenderPlan(spec, { scopeKey, contactForm });
  const pages = [{ path: plan.pages[0].path, html }];
  return {
    schema: RENDER_RESULT_SCHEMA,
    version: RENDER_RESULT_VERSION,
    specVersion: 2,
    mode: plan.mode,
    pages,
    digest: computeApprovalDigest(pages),
    provenance: plan.provenance,
    slots: plan.slots
  };
}

test('contract metadata, scope, fixtures, snapshot and boundaries are complete', () => {
  assert.equal(CONTRACT_VERSION, 1);
  assert.equal(CONTRACT_DATE, '2026-12-30');
  assert.equal(HUB_ISSUE, 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313');
  assert.equal(WORK_THREAD, 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/318');
  assert.match(STATUS, /proposed/);
  assert.match(STATUS, /awaiting-owner-approval/);
  assert.deepEqual([...SCOPE.own].sort(), [
    'docs/contracts/WS3-DEFINE.md',
    'src/ws3-define/**',
    'tests/fixtures/ws3-define/**',
    'tests/ws3-define-check.mjs'
  ]);
  assert.ok(!SCOPE.own.includes('package.json'));
  assert.ok(!SCOPE.own.includes('.github/workflows/test.yml'));
  for (const path of SCOPE.notTouched) {
    assert.equal(existsSync(join(ROOT, path)), true, 'notTouched path missing: ' + path);
  }
  for (const path of SCOPE.notTouched) {
    assert.equal(SCOPE.own.some(pattern => pattern.replace('/**', '') === path || pattern === path), false, 'scope overlap: ' + path);
  }
  for (const name of REQUIRED_FIXTURES) {
    assert.equal(existsSync(join(ROOT, FIXTURE_DIR, name)), true, 'missing fixture ' + name);
  }
  for (const fixture of [moduleFixtures, assetFixture, renderPlansFixture, contractSnapshot]) {
    assert.equal(fixture.v, 1);
    assert.equal(fixture.recordedAt, CONTRACT_DATE);
  }
  assert.equal(contractSnapshot.schema, 'launch-and-own/ws3-contract-snapshot');
  assert.equal(contractSnapshot.contract.version, CONTRACT_VERSION);
  assert.equal(contractSnapshot.contract.date, CONTRACT_DATE);
  assert.equal(contractSnapshot.contract.status, STATUS);
  assert.equal(contractSnapshot.contract.hub, HUB_ISSUE);
  assert.equal(contractSnapshot.contract.thread, WORK_THREAD);
  assert.equal(existsSync(join(ROOT, 'docs/contracts/WS3-DEFINE.md')), true);
  assert.ok(Object.keys(ws3define).length >= 100, 'index should re-export the full contract surface');
  assert.equal(new Set(REVIEW_CHECKLIST.map(entry => entry.id)).size, REVIEW_CHECKLIST.length);
  assert.ok(REVIEW_CHECKLIST.length >= 13);
  for (const entry of REVIEW_CHECKLIST) {
    assert.ok(entry.requirement.length > 20 && entry.evidence.length > 5);
  }
  const boundaryText = JSON.stringify(PROJECT_BOUNDARIES);
  for (const owner of ['#165', '#237', '#83', '#43', 'Domain/OAuth #2', 'Wiring stream']) {
    assert.ok(boundaryText.includes(owner), 'missing boundary owner ' + owner);
  }
  assert.ok(PROJECT_BOUNDARIES.every(entry => entry.ws3Boundary.length > 20));
});

test('ws3-define module is pure and not wired into Worker, config or release matrix', () => {
  const dir = join(ROOT, 'src/ws3-define');
  const files = readdirSync(dir).filter(name => name.endsWith('.mjs'));
  assert.ok(files.length >= 9, 'expected split contract modules');
  for (const name of files) {
    const source = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(source, /\bfrom\s+['"]node:/, name + ' must not import node builtins');
    assert.doesNotMatch(source, /\bimport\s*\(/, name + ' must not dynamically import');
    assert.doesNotMatch(source, /\bfetch\s*\(/, name + ' must not call fetch');
    assert.doesNotMatch(source, /\brequire\s*\(/, name + ' must not use require()');
    assert.doesNotMatch(source, /\bprocess\.(?:env|argv|cwd|exit)\b/, name + ' must not use Node process');
    assert.doesNotMatch(source, /\bBuffer\./, name + ' must not use Node Buffer');
    for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      assert.ok(/^\.\/[\w-]+\.mjs$/.test(specifier) || specifier === '../ws2-define/index.mjs',
        name + ' may only import sibling contract files or WS2 index: ' + specifier);
    }
    for (const match of source.matchAll(/\bimport\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      assert.ok(/^\.\/[\w-]+\.mjs$/.test(specifier) || specifier === '../ws2-define/index.mjs',
        name + ' side-effect import must be contract only: ' + specifier);
    }
  }
  for (const path of ['onboarding/worker.mjs', 'onboarding/wrangler.jsonc', 'distribution/release-matrix.json']) {
    assert.doesNotMatch(text(path), /ws3-define/, path + ' must not mention ws3-define');
  }
  assert.equal(Object.hasOwn(packageJson, 'workspaces'), false, 'no npm workspaces in M0');
  assert.equal(Object.hasOwn(packageJson, 'dependencies'), false, 'no new runtime dependencies in M0');
  assert.equal(packageJson.scripts.test.includes('tests/*-check.mjs'), true);
});

test('typed props schemas are closed, complete and bind only WS2 module fields', () => {
  assert.equal(PROP_CONTRACT_VERSION, 1);
  assert.deepEqual(MODULE_PROP_SCHEMA_IDS, MODULE_IDS);
  assert.equal(MODULE_PROP_SCHEMA_IDS.length, 14);
  assert.deepEqual(PROP_SCHEMA_IDS, MODULE_IDS);
  assert.deepEqual(Object.keys(PROP_TYPES).sort(), ['contactForm', 'email', 'text', 'textArray']);
  for (const moduleId of MODULE_IDS) {
    const schema = MODULE_PROP_SCHEMAS[moduleId];
    const variant = MODULE_VARIANT_INDEX[moduleId];
    assert.equal(schema.moduleId, moduleId);
    assert.equal(schema.version, 1);
    assert.equal(findPropSchema(moduleId), schema);
    assert.ok(schema.fieldNames.length >= 1);
    assert.deepEqual(schema.fieldNames, Object.keys(schema.fields));
    for (const [name, definition] of Object.entries(schema.fields)) {
      assert.ok(variant.bindings.includes(name), moduleId + '.' + name + ' is not a WS2 binding');
      assert.ok(Object.hasOwn(PROP_TYPES, definition.type), moduleId + '.' + name + ' unknown prop type');
      assert.ok(definition.source && definition.description);
      assert.ok(definition.description.length > 10);
    }
    assert.match(schema.policy, /unknown props are rejected/i);
  }
  assert.equal(findPropSchema('missing.variant'), null);

  for (const fixture of moduleFixtures.cases) {
    const validation = validateModuleProps(fixture.moduleId, fixture.props);
    assert.equal(validation.ok, true, fixture.id + ': ' + JSON.stringify(validation.errors));
    assert.equal(validation.schemaVersion, 1);
  }
  for (const spec of [fieldnoteSpec, signalSpec]) {
    const result = validateSpecTypedProps(spec);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.modules.length, spec.modules.length);
    assert.ok(result.modules.every(module => module.props && module.id));
  }
  const withDefaults = clone(fieldnoteSpec);
  delete withDefaults.tagline;
  delete withDefaults.about;
  const resolvedHero = resolveModuleProps('hero.editorial', withDefaults);
  assert.equal(resolvedHero.tagline, 'A welcoming place to discover what we do');
  assert.equal(resolvedHero.about, "We're glad you're here. Explore our services and get in touch to learn more.");
  assert.equal(validateSpecTypedProps(withDefaults).ok, true);
  assert.equal(normalizeText('  Alder   & Rye  '), 'Alder & Rye');

  assert.ok(hasCode(validateModuleProps('hero.missing', {}), 'unknown_module_id'));
  assert.ok(hasCode(validateModuleProps('header.centered', null), 'props_invalid'));
  assert.ok(hasCode(validateModuleProps('header.centered', []), 'props_invalid'));
  for (const badProp of ['class', 'html', 'style', 'url', 'onclick']) {
    const bad = validateModuleProps('header.centered', { name: 'Alder & Rye', [badProp]: 'x' });
    expectRefusal(bad, 'unknown_prop', 'unknown prop ' + badProp);
  }
  expectRefusal(validateModuleProps('header.centered', { name: 42 }), 'name_invalid_type');
  expectRefusal(validateModuleProps('header.centered', { name: '   ' }), 'name_required');
  expectRefusal(validateModuleProps('header.centered', { name: 'N'.repeat(81) }), 'name_too_long');
  expectRefusal(validateModuleProps('hero.editorial', { name: 'Alder', tagline: '<script>alert(1)</script>' }), 'forbidden_markup');
  expectRefusal(validateModuleProps('hero.editorial', { name: 'Alder', about: 'Visit https://evil.example now' }), 'forbidden_url_in_copy');
  expectRefusal(validateModuleProps('hero.editorial', { name: 'Alder', tagline: 'onclick=alert(1)' }), 'forbidden_event_handler');
  expectRefusal(validateModuleProps('hero.editorial', { name: 'Alder', tagline: '{{template}}' }), 'forbidden_template_syntax');
  expectRefusal(validateModuleProps('hero.editorial', { name: 'Alder', tagline: 'Nice\u0000copy' }), 'control_character');
  expectRefusal(validateModuleProps('hero.editorial', { name: 'Alder', tagline: 'ghp_' + 'a'.repeat(24) }), 'secret_detected');
  expectRefusal(validateModuleProps('services.stack', { services: 'One\nTwo' }), 'services_invalid_type');
  expectRefusal(validateModuleProps('services.stack', { services: [] }), 'services_required');
  expectRefusal(validateModuleProps('services.stack', { services: [''] }), 'service_empty');
  expectRefusal(validateModuleProps('services.stack', { services: ['S'.repeat(86)] }), 'service_too_long');
  expectRefusal(validateModuleProps('services.stack', { services: Array.from({ length: 7 }, (_, i) => 'S' + i) }), 'services_too_many');
  expectRefusal(validateModuleProps('contact.direct', { contactEmail: 'not-an-email' }), 'contact_email_invalid');
  expectRefusal(validateModuleProps('contact.direct', { contactEmail: 'a'.repeat(250) + '@x.example' }), 'contact_email_too_long');
  expectRefusal(validateModuleProps('contact.direct', { contactForm: contactFormAttachment }), 'unknown_prop');
  assert.equal(validateModuleProps('contact.direct', { contactEmail: '' }).ok, true);
  expectRefusal(validateModuleProps('contact.form', { contactEmail: 'hello@alder-rye.example' }), 'contact_form_required');
  expectRefusal(validateModuleProps('contact.form', { contactForm: { workerUrl: 'http://demo-form.acct.workers.dev', sitekey: 'sitekey-12345678' } }), 'invalid_worker_url');
  expectRefusal(validateModuleProps('contact.form', { contactForm: { workerUrl: 'https://evil.example/submit', sitekey: 'sitekey-12345678' } }), 'invalid_worker_url');
  expectRefusal(validateModuleProps('contact.form', { contactForm: { workerUrl: 'https://demo-form.acct.workers.dev', sitekey: 'short' } }), 'invalid_sitekey');
  expectRefusal(validateModuleProps('contact.form', { contactForm: { ...contactFormAttachment, action: 'https://evil.example' } }), 'unknown_contact_form_field');
  assert.equal(validateModuleProps('contact.form', { contactEmail: 'hello@alder-rye.example', contactForm: contactFormAttachment }).ok, true);

  const withForm = clone(withFormSpec);
  expectRefusal(validateSpecTypedProps(withForm), 'contact_form_required');
  const typedWithForm = validateSpecTypedProps(withForm, { contactForm: contactFormAttachment });
  assert.equal(typedWithForm.ok, true, JSON.stringify(typedWithForm.errors));
  const badCopy = clone(fieldnoteSpec);
  badCopy.tagline = '<img src=x onerror=alert(1)>';
  expectRefusal(validateSpecTypedProps(badCopy), 'forbidden_markup');
});

test('design manifest is versioned, deterministic, dependency-closed and validated', () => {
  assert.equal(DESIGN_MANIFEST_SCHEMA, 'launch-and-own/design-manifest');
  assert.equal(DESIGN_MANIFEST_VERSION, 1);
  assert.equal(MODULE_MANIFEST_VERSION, 1);
  assert.equal(DESIGN_RENDERER_ID, 'launch-and-own/design-renderer');
  assert.equal(DESIGN_RENDERER_VERSION, 1);
  assert.deepEqual(buildDesignManifest(), DESIGN_MANIFEST);
  assert.deepEqual(validateDesignManifest(), { ok: true, errors: [] });
  assert.equal(MODULE_MANIFESTS.length, 14);
  assert.deepEqual(MODULE_MANIFESTS.map(entry => entry.id), MODULE_IDS);
  for (const moduleId of MODULE_IDS) {
    const entry = MODULE_MANIFEST_INDEX[moduleId];
    const variant = MODULE_VARIANT_INDEX[moduleId];
    assert.equal(entry.version, MODULE_MANIFEST_VERSION);
    assert.equal(entry.contractVersion, CONTRACT_VERSION);
    assert.equal(entry.family, variant.family);
    assert.equal(entry.kind, variant.kind);
    assert.equal(entry.propSchema.id, moduleId);
    assert.equal(entry.propSchema.version, MODULE_PROP_SCHEMAS[moduleId].version);
    assert.deepEqual(entry.presetSupport, PRESET_IDS.filter(preset => PRESETS[preset].supportedModuleIds.includes(moduleId)));
    assert.equal(entry.requires.specVersion, 2);
    assert.equal(entry.requires.renderer.id, DESIGN_RENDERER_ID);
    assert.equal(entry.requires.tokens, 'ws2-semantic-tokens@1');
    assert.equal(entry.requires.assets, 'none');
    assert.deepEqual(entry.requires.shell, variant.kind === 'content' ? ['header', 'footer'] : []);
    assert.equal(entry.requires.attachment, moduleId === 'contact.form' ? 'contactForm' : null);
  }
  assert.equal(DESIGN_DEPENDENCIES.buildStep, 'none');
  assert.deepEqual(DESIGN_DEPENDENCIES.externalRuntimeDependencies, []);
  assert.equal(DESIGN_DEPENDENCIES.assetPipeline, ASSET_RULES.status);
  assert.equal(DESIGN_DEPENDENCIES.nodeBuiltins, false);
  assert.equal(DESIGN_MANIFEST.assets.enabled, false);
  assert.deepEqual(DESIGN_MANIFEST.routes.map(route => [route.id, route.page, route.urlPath, route.filePath]),
    ROUTES.map(route => [route.id, route.page, route.urlPath, route.filePath]));
  assert.equal(designManifestDigest(), nodeSha256(canonicalJson(DESIGN_MANIFEST)));
  assert.equal(designManifestDigest(), contractSnapshot.digests.manifestDigest);

  const manifestRefusal = (mutate, code) => {
    const manifest = clone(DESIGN_MANIFEST);
    mutate(manifest);
    expectRefusal(validateDesignManifest(manifest), code);
  };
  manifestRefusal(manifest => { manifest.extra = true; }, 'unknown_manifest_field');
  manifestRefusal(manifest => { manifest.version = 2; }, 'manifest_version_unsupported');
  manifestRefusal(manifest => { manifest.specVersion = 3; }, 'spec_version_unsupported');
  manifestRefusal(manifest => { manifest.renderer.version = 2; }, 'invalid_renderer_dependency');
  manifestRefusal(manifest => { manifest.dependencies.requires.push('provider-fetch@1'); }, 'unknown_dependency');
  manifestRefusal(manifest => { manifest.dependencies.externalRuntimeDependencies.push('astro'); }, 'external_dependency_forbidden');
  manifestRefusal(manifest => { manifest.dependencies.buildStep = 'vite'; }, 'build_step_forbidden');
  manifestRefusal(manifest => { manifest.dependencies.nodeBuiltins = true; }, 'runtime_boundary_forbidden');
  manifestRefusal(manifest => { manifest.assets.enabled = true; }, 'asset_pipeline_status_mismatch');
  manifestRefusal(manifest => { manifest.modules.pop(); }, 'module_count_mismatch');
  manifestRefusal(manifest => { manifest.modules[1].version = 2; }, 'module_version_unsupported');
  manifestRefusal(manifest => { manifest.modules[1].presetSupport = ['signal']; }, 'module_preset_support_mismatch');
  manifestRefusal(manifest => { manifest.modules[1].requires.endpoint = 'https://evil.example'; }, 'unknown_module_dependency_field');
  manifestRefusal(manifest => { manifest.modules[1].requires.assets = 'remote'; }, 'module_asset_dependency_forbidden');
  manifestRefusal(manifest => { manifest.modules[9].requires.attachment = null; }, 'module_attachment_dependency_mismatch');
  manifestRefusal(manifest => { manifest.modules[1].id = manifest.modules[2].id; }, 'duplicate_module_id');
  manifestRefusal(manifest => { manifest.routes[0].filePath = 'public/extra.html'; }, 'route_table_mismatch');
  manifestRefusal(manifest => { manifest.routes[0].urlAliases = ['/other']; }, 'route_alias_mismatch');

  assert.equal(checkSpecDependencies(fieldnoteSpec).ok, true);
  assert.equal(checkSpecDependencies(signalSpec).ok, true);
  expectRefusal(checkSpecDependencies(withFormSpec), 'contact_form_required');
  assert.equal(checkSpecDependencies(withFormSpec, { contactForm: contactFormAttachment }).ok, true);
  expectRefusal(checkSpecDependencies(withFormSpec, { contactForm: { workerUrl: 'http://bad.example', sitekey: 'sitekey-12345678' } }), 'invalid_worker_url');
  const withAssetField = clone(fieldnoteSpec);
  withAssetField.images = [];
  expectRefusal(checkSpecDependencies(withAssetField), 'unknown_field');
  const noServices = clone(fieldnoteSpec);
  noServices.services = [];
  expectRefusal(checkSpecDependencies(noServices), 'services_required_for_module');
  const legacyCheck = checkSpecDependencies(legacySpec);
  expectRefusal(legacyCheck, 'unsupported_site_spec_version');
});

test('deterministic slot plans, IDs, static routes and render plans match fixtures', () => {
  assert.equal(SHELL_SLOTS_SCHEMA, 'launch-and-own/shell-slots');
  assert.equal(SHELL_SLOTS_VERSION, 1);
  assert.equal(SLOT_PLAN_SCHEMA, 'launch-and-own/shell-slot-plan');
  assert.equal(SLOT_PLAN_VERSION, 1);
  assert.deepEqual(SHELL_SLOTS.slots.map(slot => slot.id), ['root', 'header', 'main', 'footer']);
  assert.ok(SHELL_SLOTS.rules.length >= 6);
  assert.ok(SHELL_SLOTS.rules.some(rule => /scopeKey/.test(rule)));

  const fieldnotePlan = buildRenderPlan(fieldnoteSpec, { scopeKey: 'site:alder-rye-fixture' });
  const signalPlan = buildRenderPlan(signalSpec, { scopeKey: 'site:northline-works-fixture' });
  assert.equal(RENDER_PLAN_SCHEMA, 'launch-and-own/render-plan');
  assert.equal(RENDER_PLAN_VERSION, 1);
  assert.deepEqual(fieldnotePlan, renderPlansFixture.plans['site-spec-v2.fieldnote.json']);
  assert.deepEqual(signalPlan, renderPlansFixture.plans['site-spec-v2.signal.json']);
  assert.equal(fieldnotePlan.planDigest, contractSnapshot.fixtureDigests['render-plans.json']['site-spec-v2.fieldnote.json']);
  assert.equal(signalPlan.planDigest, contractSnapshot.fixtureDigests['render-plans.json']['site-spec-v2.signal.json']);
  assert.equal(fieldnotePlan.planDigest, nodeSha256(canonicalJson((({ planDigest: _d, ...rest }) => rest)(fieldnotePlan))));
  assert.deepEqual(validateRenderPlan(fieldnotePlan), { ok: true, errors: [] });
  assert.deepEqual(validateRenderPlan(signalPlan), { ok: true, errors: [] });
  assert.deepEqual(buildRenderPlan(fieldnoteSpec, { scopeKey: 'site:alder-rye-fixture' }), fieldnotePlan);
  assert.equal(JSON.stringify(fieldnotePlan).includes('site:alder-rye-fixture'), false);
  assert.equal(JSON.stringify(signalPlan).includes('site:northline-works-fixture'), false);

  const fieldnoteSlots = buildSlotPlan(fieldnoteSpec, { scopeKey: 'site:alder-rye-fixture' });
  assert.deepEqual(planShellSlots(fieldnoteSpec, { scopeKey: 'site:alder-rye-fixture' }), fieldnoteSlots);
  assert.deepEqual(validateSlotPlan(fieldnoteSlots), { ok: true, errors: [] });
  assert.deepEqual(validateSlotPlan(signalPlan.slots), { ok: true, errors: [] });
  assert.equal(fieldnoteSlots.root.instanceId, scopeFixture.cases.find(item => item.id === 'fieldnote.root').instanceId);
  for (const [id, slot] of [
    ['fieldnote.header', fieldnoteSlots.header],
    ['fieldnote.hero', fieldnoteSlots.pages[0].slots[0]],
    ['fieldnote.services', fieldnoteSlots.pages[0].slots[1]],
    ['fieldnote.about', fieldnoteSlots.pages[0].slots[2]],
    ['fieldnote.contact', fieldnoteSlots.pages[0].slots[3]],
    ['fieldnote.footer', fieldnoteSlots.footer]
  ]) {
    const expected = scopeFixture.cases.find(item => item.id === id).instanceId;
    assert.equal(slot.instanceId, expected, id);
  }
  assert.equal(signalPlan.slots.root.instanceId, scopeFixture.cases.find(item => item.id === 'signal.root').instanceId);
  assert.equal(signalPlan.slots.pages.length, 4);
  assert.deepEqual(signalPlan.pages.map(page => page.path), ROUTE_RULES.outputsByLayout['multi-page']);
  assert.deepEqual(fieldnotePlan.pages.map(page => page.path), ['public/index.html']);
  assert.deepEqual(fieldnoteSlots.pages[0].slots.map(slot => slot.slot), ['index:01', 'index:02', 'index:03', 'index:04']);
  assert.deepEqual(signalPlan.slots.pages.map(page => [page.page, page.slots.map(slot => slot.slot)]), [
    ['index', ['index:01', 'index:02']],
    ['about', ['about:01']],
    ['services', ['services:01']],
    ['contact', ['contact:01']]
  ]);
  assert.equal(CONTENT_SLOT_PATTERN.test('index:01'), true);
  assert.equal(CONTENT_SLOT_PATTERN.test('index:1'), false);
  assert.equal(anchorIdForInstance('lo-0123456789ab'), 'lo-0123456789ab');
  assert.equal(fragmentForInstance('lo-0123456789ab'), '#lo-0123456789ab');
  assert.throws(() => anchorIdForInstance('bad'));
  for (const slot of fieldnoteSlots.pages[0].slots) {
    assert.equal(validateUrl(slot.fragment, { kind: 'fragment' }).ok, true);
  }
  assert.throws(() => buildSlotPlan(fieldnoteSpec, { scopeKey: 'hello@example.com' }));
  assert.throws(() => buildSlotPlan(fieldnoteSpec, {}));
  assert.throws(() => buildRenderPlan({ ...fieldnoteSpec, preset: 'neon' }, { scopeKey: 'site:alder-rye-fixture' }));
  assert.throws(() => buildRenderPlan(withFormSpec, { scopeKey: 'site:alder-rye-fixture' }));
  assert.throws(() => buildRenderPlan(withFormSpec, {
    scopeKey: 'site:alder-rye-fixture',
    contactForm: { workerUrl: 'http://bad.example', sitekey: 'sitekey-12345678' }
  }));

  const differentScope = buildRenderPlan(fieldnoteSpec, { scopeKey: 'site:other-fixture' });
  assert.notEqual(differentScope.slots.root.instanceId, fieldnotePlan.slots.root.instanceId);
  assert.deepEqual(differentScope.pages.map(page => page.path), fieldnotePlan.pages.map(page => page.path));

  const slotRefusal = mutate => {
    const plan = clone(fieldnoteSlots);
    mutate(plan);
    expectRefusal(validateSlotPlan(plan));
  };
  slotRefusal(plan => { delete plan.header; });
  slotRefusal(plan => { plan.header.slot = 'header'; plan.header.page = 'index'; });
  slotRefusal(plan => { plan.pages[0].path = 'public/extra.html'; });
  slotRefusal(plan => { plan.pages[0].slots[1].instanceId = 'lo-0123456789ab'; });
  slotRefusal(plan => { plan.pages[0].slots[0].slot = 'index:02'; });
  slotRefusal(plan => { plan.pages[0].slots[0].headingLevel = 2; });
  slotRefusal(plan => { plan.scopeKey = 'site:alder-rye-fixture'; });
  slotRefusal(plan => { plan.footer = clone(plan.header); });

  const planRefusal = mutate => {
    const plan = clone(fieldnotePlan);
    mutate(plan);
    expectRefusal(validateRenderPlan(plan));
  };
  planRefusal(plan => { plan.planDigest = '0'.repeat(64); });
  planRefusal(plan => { plan.pages[0].path = 'public/about/index.html'; });
  planRefusal(plan => { plan.slots.pages[0].slots[0].moduleId = 'about.prose'; });
  planRefusal(plan => { plan.scopeKey = 'site:alder-rye-fixture'; });
  planRefusal(plan => { plan.provenance.specDigest = 'f'.repeat(64); });
  planRefusal(plan => { plan.specVersion = 3; });

  assert.deepEqual(exportPathsForLayout('single-page'), { canonical: ['public/index.html'], local: ['index.html'] });
  assert.deepEqual(exportPathsForLayout('multi-page'), {
    canonical: [...ROUTE_RULES.outputsByLayout['multi-page']],
    local: ['index.html', 'about/index.html', 'services/index.html', 'contact/index.html']
  });
  assert.equal(toLocalExportPath('public/about/index.html'), 'about/index.html');
  assert.throws(() => toLocalExportPath('public/extra/index.html'));
  assert.throws(() => toLocalExportPath('../index.html'));
  assert.throws(() => exportPathsForLayout('grid'));
});

test('render contract verifies synthetic sample pages, form sample, digest and safety refusals', () => {
  assert.equal(RENDER_CONTRACT.schema, 'launch-and-own/render-contract');
  assert.equal(RENDER_CONTRACT.version, 1);
  assert.equal(RENDER_CONTRACT.validation.noRendererImplemented, true);
  assert.equal(RENDER_CONTRACT.output.pageLimitBytes, MAX_PAGE_HTML_BYTES);
  assert.equal(MAX_PAGE_HTML_BYTES, 32768);
  assert.equal(RENDER_RESULT_SCHEMA, 'launch-and-own/render-result');
  assert.equal(RENDER_RESULT_VERSION, 1);
  assert.equal(SAFETY_CONSTANTS.maxRenderedHtmlBytes, 32768);
  assert.equal(sampleHtml.length > 1000, true);
  assert.equal(formSampleHtml.length > 1000, true);

  const sampleCheck = validateRenderedHtml(sampleHtml);
  assert.deepEqual(sampleCheck.errors, []);
  assert.equal(sampleCheck.bytes, utf8ByteLength(sampleHtml));
  assert.equal(sampleCheck.bytes, contractSnapshot.sampleExport.pageBytes);
  assert.equal(nodeSha256(sampleHtml), contractSnapshot.fixtureDigests['rendered-contract-sample.html']);
  assert.equal(nodeSha256(formSampleHtml), contractSnapshot.fixtureDigests['rendered-contract-form-sample.html']);
  assert.deepEqual(validateRenderedHtml(formSampleHtml, { contactForm: true }).errors, []);
  expectRefusal(validateRenderedHtml(formSampleHtml.replace(TURNSTILE_SCRIPT_TAG, ''), { contactForm: true }), 'turnstile_script_required');
  const formWithoutAttachment = validateRenderedHtml(formSampleHtml, { contactForm: false });
  expectRefusal(formWithoutAttachment);

  const fieldnotePlan = buildRenderPlan(fieldnoteSpec, { scopeKey: 'site:alder-rye-fixture' });
  const sampleResult = sampleRenderResult(fieldnoteSpec, sampleHtml, 'site:alder-rye-fixture');
  assert.deepEqual(validateRenderResult(sampleResult, { spec: fieldnoteSpec, scopeKey: 'site:alder-rye-fixture' }), { ok: true, errors: [] });
  assert.equal(sampleResult.digest, contractSnapshot.sampleExport.approvalDigest);
  assert.equal(computeApprovalDigest(sampleResult.pages), sampleResult.digest);
  assert.equal(sampleResult.provenance.specDigest, fieldnotePlan.specDigest);
  assert.deepEqual(sampleResult.slots, fieldnotePlan.slots);
  assert.equal(validateNoSecrets(sampleResult).ok, true);

  const formSpec = clone(fieldnoteSpec);
  formSpec.modules = [
    { id: 'header.centered' },
    { id: 'hero.editorial' },
    { id: 'contact.form' },
    { id: 'footer.minimal' }
  ];
  const formResult = sampleRenderResult(formSpec, formSampleHtml, 'site:alder-rye-fixture', contactFormAttachment);
  const formValidation = validateRenderResult(formResult, {
    spec: formSpec,
    scopeKey: 'site:alder-rye-fixture',
    contactForm: contactFormAttachment
  });
  assert.deepEqual(formValidation.errors, []);
  expectRefusal(validateRenderResult(formResult, { spec: formSpec, scopeKey: 'site:alder-rye-fixture' }), 'invalid_render_input');

  const resultRefusal = (mutate, code, options = {}) => {
    const result = clone(sampleResult);
    mutate(result);
    const validation = validateRenderResult(result, {
      spec: fieldnoteSpec,
      scopeKey: 'site:alder-rye-fixture',
      ...options
    });
    expectRefusal(validation, code);
  };
  resultRefusal(result => { result.onWrite = () => {}; }, 'unknown_result_field');
  resultRefusal(result => { result.digest = '0'.repeat(64); }, 'approval_digest_mismatch');
  resultRefusal(result => { result.pages[0].path = 'public/extra.html'; }, 'render_page_mismatch');
  resultRefusal(result => { result.pages.push({ path: 'public/about/index.html', html: sampleHtml }); }, 'route_count_mismatch');
  resultRefusal(result => { result.provenance.specDigest = 'f'.repeat(64); }, 'provenance_mismatch');
  resultRefusal(result => { result.slots.pages[0].slots[0].instanceId = 'lo-0123456789ab'; }, 'slot_plan_mismatch');
  resultRefusal(result => { result.schema = 'wrong'; }, 'invalid_result_schema');
  resultRefusal(result => { result.version = 2; }, 'invalid_result_version');
  resultRefusal(result => { result.specVersion = 3; }, 'spec_version_unsupported');
  resultRefusal(result => { result.mode = 'multi-page'; }, 'layout_mismatch');
  resultRefusal(result => { delete result.provenance; }, 'missing_result_field');

  const htmlMutation = (mutate, code) => {
    const html = mutate(sampleHtml);
    const result = sampleRenderResult(fieldnoteSpec, html, 'site:alder-rye-fixture');
    expectRefusal(validateRenderResult(result, { spec: fieldnoteSpec, scopeKey: 'site:alder-rye-fixture' }), code);
  };
  htmlMutation(html => html.replace('</body>', '<script>alert(1)</script></body>'), 'script_not_allowed');
  htmlMutation(html => html.replace('<main id="main">', '<main id="main"><img src="https://evil.example/a.png">'), 'tag_not_allowed');
  htmlMutation(html => html.replace('<main id="main">', '<main id="main"><iframe src="https://evil.example"></iframe>'), 'tag_not_allowed');
  htmlMutation(html => html.replace('<h1 class="lo-heading">', '<h1 class="lo-heading" onclick="alert(1)">'), 'attribute_not_allowed');
  htmlMutation(html => html.replace('<h1 class="lo-heading">', '<h1 class="lo-heading" style="color:red">'), 'attribute_not_allowed');
  htmlMutation(html => html.replace('class="lo-heading"', 'class="lo-heading lo-evil"'), 'class_not_allowlisted');
  htmlMutation(html => html.replace('href="mailto:hello@alder-rye.example"', 'href="javascript:alert(1)"'), 'route_not_allowlisted');
  htmlMutation(html => html.replace('Alder &amp; Rye is a fictional neighborhood bakery.</p>', 'Alder & Rye is a fictional bakery.</p>'), 'unescaped_text_ampersand');
  htmlMutation(html => html.replace('Alder &amp; Rye is a fictional neighborhood bakery.</p>', 'Alder <b>Rye</b> bakery.</p>'), 'tag_not_allowed');
  htmlMutation(html => html.replace('data-lo-scope="lo-da0b06d46e73"', 'data-lo-scope="lo-0123456789ab"'), 'unexpected_scope_id');
  htmlMutation(html => html.replace('data-lo-scope="lo-da0b06d46e73"', 'data-lo-scope="lo-da0b06d46e73"').replace(' data-lo-scope="lo-bcd8e5fba361"', ''), 'missing_scope_id');
  htmlMutation(html => html.replace('Slow meals, baked in the neighborhood', 'site:alder-rye-fixture'), 'scope_key_leak');
  htmlMutation(html => html.replace('color: var(--lo-text-primary);', 'color: var(--lo-unknown-token);'), 'scoped_css_invalid');
  htmlMutation(html => html.replace('--lo-text-primary: #1e2620;', '--lo-text-primary: #ffffff;'), 'scoped_css_invalid');
  htmlMutation(html => html.replace('[data-lo-scope="lo-bbece74046e8"] .lo-header {', '.lo-header {'), 'scoped_css_invalid');
  htmlMutation(html => html.replace('</body>', '<style>.evil { color: red; }</style></body>'), 'unscoped_style_block');
  htmlMutation(html => html.replace('</body>', ' '.repeat(40000) + '</body>'), 'html_too_large');
  htmlMutation(html => html.replace('Alder &amp; Rye is a fictional neighborhood bakery.</p>', 'Alder &amp; Rye ghp_' + 'a'.repeat(24) + '</p>'), 'secret_detected');
  htmlMutation(html => html.replace('</head>', '<!-- comment --></head>'), 'html_comment_forbidden');
  htmlMutation(html => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''), 'csp_meta_required');
  htmlMutation(html => html.replace("script-src https://static.cloudflareinsights.com", "script-src 'unsafe-inline'"), 'csp_unsafe_script');
  htmlMutation(html => html.replace('https://cloudflareinsights.com', 'https://evil.example'), 'csp_origin_not_allowed');
  htmlMutation(html => html.replace('<meta name="viewport" content="width=device-width,initial-scale=1">', ''), 'structure_required');
  htmlMutation(html => html.replace('<h1 class="lo-heading">Slow meals, baked in the neighborhood</h1>', ''), 'heading_order');
  htmlMutation(html => html.replace('<style>', '<style data-x="1">'), 'style_attributes_forbidden');
  htmlMutation(html => html.replace('</style>', ' .evil{color:red}</style>'), 'scoped_css_invalid');

  const extraResult = clone(sampleResult);
  extraResult.pages[0].html = extraResult.pages[0].html.replace('Alder &amp; Rye</a>', 'site:alder-rye-fixture</a>');
  extraResult.digest = computeApprovalDigest(extraResult.pages);
  expectRefusal(validateRenderResult(extraResult, { spec: fieldnoteSpec, scopeKey: 'site:alder-rye-fixture' }), 'scope_key_leak');
  const frozenResult = sampleResult;
  const snapshotBefore = JSON.stringify(frozenResult);
  validateRenderResult(frozenResult, { spec: fieldnoteSpec, scopeKey: 'site:alder-rye-fixture' });
  assert.equal(JSON.stringify(frozenResult), snapshotBefore);
});

const formScope = 'data-lo-scope="lo-8a35864ad8ff"';
test('render accepts escaped markup in title and textarea with the real contact scope', () => {
  const spec = clone(fieldnoteSpec);
  spec.modules = ['header.centered', 'hero.editorial', 'contact.form', 'footer.minimal'].map(id => ({ id }));
  const options = { spec, scopeKey: 'site:alder-rye-fixture', contactForm: contactFormAttachment };
  const html = formSampleHtml.replace(/<\/(title|textarea)>/g, '&lt;span&gt;&amp;&lt;/span&gt;$&');
  const result = sampleRenderResult(spec, html, options.scopeKey, options.contactForm);
  assert.deepEqual(validateRenderResult(result, options), { ok: true, errors: [] });
});

for (const [name, mutate] of [
  ['worker and CSP', html => html.replaceAll('demo-form.', 'other-form.')],
  ['CSP alone', html => html.replace('form-action https://demo-form.', 'form-action https://other-form.')],
  ['sitekey', html => html.replace('sitekey-12345678', 'sitekey-87654321')],
  ['missing method', html => html.replace(' method="post"', '')],
  ['missing form', html => html.replace(/<form [^>]+>|<\/form>/g, '')],
  ['duplicate form', html => html.replace('</form>', '</form><form method="post"></form>')],
  ['scope in text', html => html.replace(formScope, '').replace('</p>', formScope + '</p>')],
  ...['title', 'textarea'].map(tag => [
    'scope inside ' + tag,
    html => html.replace(formScope, '').replace('</' + tag + '>', '<span ' + formScope + '></span></' + tag + '>')
  ]),
  ['duplicate scope', html => html.replace('</p>', '</p><p ' + formScope + '>Extra</p>')]
]) {
  test('render refuses ' + name + ' with recomputed digest', () => {
    const spec = clone(fieldnoteSpec);
    spec.modules = ['header.centered', 'hero.editorial', 'contact.form', 'footer.minimal'].map(id => ({ id }));
    const options = { spec, scopeKey: 'site:alder-rye-fixture', contactForm: contactFormAttachment };
    const result = sampleRenderResult(spec, mutate(formSampleHtml), options.scopeKey, options.contactForm);
    const validation = validateRenderResult(result, options);
    if (name.startsWith('scope inside')) {
      expectRefusal(validation, 'unescaped_text_markup');
      expectRefusal(validation, 'missing_scope_id');
      assert.equal(validateRenderedHtml(result.pages[0].html, {
        contactForm: options.contactForm
      }).scopeIds.includes('lo-8a35864ad8ff'), false);
    }
    assert.equal(validation.ok, false);
  });
}

test('render refuses a form on a page without contact.form even with an attachment', () => {
  const options = { spec: fieldnoteSpec, scopeKey: 'site:alder-rye-fixture', contactForm: contactFormAttachment };
  const html = sampleHtml.replace('</main>', '<form method="post"></form></main>');
  const result = sampleRenderResult(fieldnoteSpec, html, options.scopeKey, options.contactForm);
  expectRefusal(validateRenderResult(result, options), 'contact_form_not_allowed');
});

test('export manifest is deterministic, digest-bound, copy-free and refuses stale/substituted evidence', () => {
  assert.equal(EXPORT_MANIFEST_SCHEMA, 'launch-and-own/design-export');
  assert.equal(EXPORT_MANIFEST_VERSION, 1);
  assert.equal(EXPORT_CONTRACT.manifestSchema, EXPORT_MANIFEST_SCHEMA);
  assert.equal(EXPORT_CONTRACT.manifestVersion, EXPORT_MANIFEST_VERSION);
  assert.equal(EXPORT_CONTRACT.fields.length, 10);
  assert.equal(EXPORT_CONTRACT.pageFields.length, 7);
  assert.equal(EXPORT_NOTICE, 'This design export manifest is not an approval or deployed website.');

  const fieldnotePlan = buildRenderPlan(fieldnoteSpec, { scopeKey: 'site:alder-rye-fixture' });
  const pages = [{ path: fieldnotePlan.pages[0].path, html: sampleHtml }];
  const manifest = buildExportManifest({ spec: fieldnoteSpec, pages });
  assert.deepEqual(buildExportManifest({ spec: fieldnoteSpec, pages }), manifest);
  assert.deepEqual(Object.keys(manifest), EXPORT_CONTRACT.fields);
  assert.equal(manifest.schema, EXPORT_MANIFEST_SCHEMA);
  assert.equal(manifest.version, EXPORT_MANIFEST_VERSION);
  assert.equal(manifest.specVersion, 2);
  assert.equal(manifest.mode, 'single-page');
  assert.equal(manifest.pageCount, 1);
  assert.equal(manifest.notice, EXPORT_NOTICE);
  assert.equal(manifest.pages[0].page, 'index');
  assert.equal(manifest.pages[0].routeId, 'index');
  assert.equal(manifest.pages[0].path, 'public/index.html');
  assert.equal(manifest.pages[0].urlPath, '/');
  assert.equal(manifest.pages[0].localPath, 'index.html');
  assert.equal(manifest.pages[0].sha256, nodeSha256(sampleHtml));
  assert.equal(manifest.pages[0].bytes, utf8ByteLength(sampleHtml));
  assert.equal(manifest.approvalDigest, contractSnapshot.sampleExport.approvalDigest);
  assert.equal(manifest.specDigest, contractSnapshot.sampleExport.specDigest);
  assert.equal(manifest.pages[0].sha256, contractSnapshot.sampleExport.pageSha256);
  assert.equal(manifest.pages[0].bytes, contractSnapshot.sampleExport.pageBytes);
  assert.equal(manifest.pages[0].localPath, contractSnapshot.sampleExport.localPath);
  assert.equal(nodeSha256(canonicalJson(manifest)), contractSnapshot.sampleExport.manifestDigest);
  assert.equal(canonicalJson(manifest.provenance), canonicalJson(fieldnotePlan.provenance));
  const serialized = JSON.stringify(manifest);
  for (const copy of [fieldnoteSpec.name, fieldnoteSpec.tagline, fieldnoteSpec.about, fieldnoteSpec.contactEmail, ...fieldnoteSpec.services]) {
    assert.equal(serialized.includes(copy), false, 'export manifest must not include customer copy: ' + copy);
  }
  assert.equal(serialized.includes('site:alder-rye-fixture'), false);
  assert.equal(serialized.includes('<'), false, 'export manifest must not include HTML');
  assert.deepEqual(validateExportManifest(manifest, { spec: fieldnoteSpec, pages }), { ok: true, errors: [] });
  assert.deepEqual(validateExportManifest(manifest), { ok: true, errors: [] });

  const signalPlan = buildRenderPlan(signalSpec, { scopeKey: 'site:northline-works-fixture' });
  const multiPages = signalPlan.pages.map((page, index) => ({ path: page.path, html: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Fixture"><title>Fixture ' + index + '</title></head><body><main><h1>Fixture ' + index + '</h1></main></body></html>' }));
  const multiManifest = buildExportManifest({ spec: signalSpec, pages: multiPages });
  assert.equal(multiManifest.mode, 'multi-page');
  assert.equal(multiManifest.pageCount, 4);
  assert.deepEqual(multiManifest.pages.map(page => page.path), ROUTE_RULES.outputsByLayout['multi-page']);
  assert.deepEqual(multiManifest.pages.map(page => page.localPath), ['index.html', 'about/index.html', 'services/index.html', 'contact/index.html']);
  assert.deepEqual(validateExportManifest(multiManifest, { spec: signalSpec, pages: multiPages }), { ok: true, errors: [] });
  assert.throws(() => buildExportManifest({ spec: fieldnoteSpec, pages: [] }));
  assert.throws(() => buildExportManifest({ spec: fieldnoteSpec, pages: [{ path: 'public/extra.html', html: 'x' }] }));
  assert.throws(() => buildExportManifest({ spec: signalSpec, pages: [multiPages[1], multiPages[0], multiPages[2], multiPages[3]] }));

  const manifestRefusal = (mutate, code, options = { spec: fieldnoteSpec, pages }) => {
    const copy = clone(manifest);
    mutate(copy);
    expectRefusal(validateExportManifest(copy, options), code);
  };
  manifestRefusal(manifest => { manifest.extra = true; }, 'unknown_export_field');
  manifestRefusal(manifest => { delete manifest.notice; }, 'missing_export_field');
  manifestRefusal(manifest => { manifest.schema = 'wrong'; }, 'invalid_export_schema');
  manifestRefusal(manifest => { manifest.version = 2; }, 'export_version_unsupported');
  manifestRefusal(manifest => { manifest.specVersion = 3; }, 'spec_version_unsupported');
  manifestRefusal(manifest => { manifest.notice = 'Approved'; }, 'export_notice_invalid');
  manifestRefusal(manifest => { manifest.mode = 'grid'; }, 'unsupported_layout');
  manifestRefusal(manifest => { manifest.approvalDigest = '0'.repeat(64); }, 'approval_digest_mismatch');
  manifestRefusal(manifest => { manifest.pages[0].sha256 = '0'.repeat(64); }, 'stale_page_evidence');
  manifestRefusal(manifest => { manifest.pages[0].bytes += 1; }, 'stale_page_evidence');
  manifestRefusal(manifest => { manifest.specDigest = 'f'.repeat(64); }, 'export_spec_digest_mismatch');
  manifestRefusal(manifest => { manifest.provenance.preset = 'signal'; }, 'stale_provenance');
  manifestRefusal(manifest => { manifest.provenance.name = 'Alder & Rye'; }, 'invalid_provenance_fields');
  manifestRefusal(manifest => { manifest.pages[0].path = 'public/extra.html'; }, 'export_page_mismatch');
  manifestRefusal(manifest => { manifest.pages[0].localPath = '../index.html'; }, 'local_path_mismatch');
  manifestRefusal(manifest => { manifest.pageCount = 2; }, 'page_count_mismatch');
  manifestRefusal(manifest => { manifest.secretNote = 'ghp_' + 'a'.repeat(24); }, 'unknown_export_field');
  manifestRefusal(manifest => { manifest.provenance.scopeKey = 'site:alder-rye-fixture'; }, 'scope_key_leak');
  manifestRefusal(manifest => { manifest.provenance.assetStatus = 'approved'; }, 'invalid_provenance');

  expectRefusal(validateExportManifest(manifest, {
    spec: fieldnoteSpec,
    pages: [{ path: 'public/index.html', html: sampleHtml + ' ' }]
  }), 'stale_page_evidence');
  expectRefusal(validateExportManifest(manifest, {
    spec: fieldnoteSpec,
    pages: [{ path: 'public/index.html', html: '<!doctype html><p>substituted</p>' }]
  }), 'stale_page_evidence');
  expectRefusal(validateExportManifest(manifest, {
    spec: signalSpec,
    pages
  }), 'export_spec_digest_mismatch');
  expectRefusal(validateExportManifest(manifest, {
    spec: fieldnoteSpec,
    pages: [pages[0], pages[0]]
  }), 'export_page_count_mismatch');
  expectRefusal(validateExportManifest(manifest, {
    spec: fieldnoteSpec,
    pages: [{ path: 'public/about/index.html', html: sampleHtml }]
  }), 'export_page_mismatch');

  let callbackCalls = 0;
  const manifestWithCallback = clone(manifest);
  manifestWithCallback.onWrite = () => { callbackCalls += 1; };
  expectRefusal(validateExportManifest(manifestWithCallback, { spec: fieldnoteSpec, pages }), 'unknown_export_field');
  assert.equal(callbackCalls, 0, 'export validation must never invoke callbacks');
  const manifestBefore = JSON.stringify(manifest);
  validateExportManifest(manifest, { spec: fieldnoteSpec, pages });
  assert.equal(JSON.stringify(manifest), manifestBefore);
});

test('asset rights/status metadata validates while admission is always refused in M0/M1', () => {
  assert.equal(ASSET_CONTRACT_SCHEMA, 'launch-and-own/asset-rights');
  assert.equal(ASSET_CONTRACT_VERSION, 1);
  assert.equal(ASSET_RIGHTS_CONTRACT.pipeline.enabled, false);
  assert.equal(ASSET_RIGHTS_CONTRACT.pipeline.status, ASSET_RULES.status);
  assert.equal(ASSET_RIGHTS_CONTRACT.pipeline.owner, 'WS3');
  assert.equal(ASSET_RIGHTS_CONTRACT.maxAssetBytes, ASSET_RULES.maxAssetBytes);
  assert.equal(ASSET_RIGHTS_CONTRACT.maxAssetsPerSite, ASSET_RULES.maxAssetsPerSite);
  assert.deepEqual(ASSET_RIGHTS_CONTRACT.extensionAllowlist, ASSET_RULES.extensionAllowlist);
  assert.deepEqual(ASSET_RIGHTS_CONTRACT.statuses, ['pending', 'approved', 'rejected', 'revoked']);
  assert.deepEqual(Object.keys(ASSET_RIGHTS_CONTRACT.rightsBases), ['original', 'licensed', 'public-domain']);
  assert.equal(ASSET_RIGHTS_CONTRACT.rules.length >= 8, true);

  const records = assetFixture.records;
  assert.equal(validateAssetSet(records).ok, true, JSON.stringify(validateAssetSet(records).errors));
  assert.equal(validateAssetSet(records).errors.length, 0);
  for (const record of records) assert.equal(validateAssetRecord(record).ok, true);
  assert.equal(assetSetDigest(records), contractSnapshot.fixtureDigests['asset-records.json']);
  assert.equal(assetRecordDigest(records[0]).length, 64);
  const admission = admitAssets(records);
  assert.equal(admission.ok, false);
  assert.deepEqual(admission.admitted, []);
  assert.ok(hasCode(admission, 'assets_disabled'));
  assert.ok(hasCode(admission, 'asset_not_approved'));
  const approvedOnly = admitAssets([records[1]]);
  assert.equal(approvedOnly.ok, false);
  assert.deepEqual(approvedOnly.admitted, []);
  assert.deepEqual(codes(approvedOnly), ['assets_disabled']);
  assert.deepEqual(admitAssets([]).admitted, []);
  assert.ok(hasCode(admitAssets([]), 'assets_disabled'));

  const assetRefusal = (mutate, code) => {
    const record = clone(records[0]);
    mutate(record);
    expectRefusal(validateAssetRecord(record), code);
  };
  assetRefusal(record => { record.path = record.path.replace('.png', '.svg'); record.extension = 'svg'; }, 'asset_extension_forbidden');
  assetRefusal(record => { record.path = 'https://example.com/a.png'; }, 'invalid_asset_path');
  assetRefusal(record => { record.path = '/assets/' + 'c'.repeat(64) + '.png'; }, 'asset_digest_mismatch');
  assetRefusal(record => { record.sha256 = 'short'; }, 'invalid_asset_digest');
  assetRefusal(record => { record.extension = 'jpg'; }, 'asset_extension_mismatch');
  assetRefusal(record => { record.mediaType = 'image/gif'; }, 'asset_media_type_mismatch');
  assetRefusal(record => { record.bytes = 0; }, 'invalid_asset_bytes');
  assetRefusal(record => { record.bytes = 1.5; }, 'invalid_asset_bytes');
  assetRefusal(record => { record.bytes = ASSET_RULES.maxAssetBytes + 1; }, 'asset_too_large');
  assetRefusal(record => { record.altText = ''; }, 'asset_alt_text_required');
  assetRefusal(record => { record.altText = '<img onerror=alert(1)>'; }, 'forbidden_markup');
  assetRefusal(record => { record.altText = 'https://evil.example/x.png'; }, 'forbidden_url_in_copy');
  assetRefusal(record => { record.rights.basis = 'unknown'; }, 'invalid_rights_basis');
  assetRefusal(record => { record.rights.license = 'cc0-1.0'; }, 'invalid_asset_license');
  assetRefusal(record => { record.rights.holder = '<b>Alder</b>'; }, 'forbidden_markup');
  assetRefusal(record => { record.rights.extra = 'x'; }, 'unknown_asset_rights_field');
  assetRefusal(record => { record.rights.basis = 'licensed'; record.rights.license = 'commercial-license'; record.rights.evidence = null; }, 'rights_evidence_required');
  assetRefusal(record => { record.rights.evidence = 'ghp_' + 'a'.repeat(24); }, 'secret_detected');
  assetRefusal(record => { record.status = 'live'; }, 'invalid_asset_status');
  expectRefusal(validateAssetRecord(records[0], { requireApproved: true }), 'asset_not_approved');
  assetRefusal(record => { record.provenance.source = ''; }, 'text_required');
  assetRefusal(record => { record.provenance.recordedAt = '30-12-2026'; }, 'invalid_asset_provenance_date');
  assetRefusal(record => { record.provenance.extra = 'x'; }, 'unknown_asset_provenance_field');
  assetRefusal(record => { record.provenance.note = 'ghp_' + 'a'.repeat(24); }, 'secret_detected');
  assetRefusal(record => { record.extra = 'x'; }, 'unknown_asset_field');
  expectRefusal(validateAssetRecord(null), 'invalid_asset_record');
  expectRefusal(validateAssetSet('nope'), 'invalid_asset_set');
  expectRefusal(validateAssetSet([records[0], records[0]]), 'duplicate_asset_path');
  expectRefusal(validateAssetSet(Array.from({ length: 13 }, () => clone(records[0]))), 'too_many_assets');

  let callbackCalls = 0;
  const callbackRecord = clone(records[1]);
  callbackRecord.onUpload = () => { callbackCalls += 1; };
  expectRefusal(admitAssets([callbackRecord]), 'assets_disabled');
  assert.ok(hasCode(admitAssets([callbackRecord]), 'unknown_asset_field'));
  assert.equal(callbackCalls, 0, 'asset admission must never invoke callbacks');
  const recordsBefore = JSON.stringify(records);
  admitAssets(records);
  assert.equal(JSON.stringify(records), recordsBefore);
});

test('safety helpers enforce escaped content, validated URLs, closed classes and secret refusal', () => {
  assert.equal(SAFETY_CONTRACT.schema, 'launch-and-own/render-safety');
  assert.equal(SAFETY_CONTRACT.version, 1);
  assert.equal(SAFETY_CONTRACT.urlKinds.length, 6);
  assert.equal(escapeHtml('<script>alert("x & \'y\'")</script>'), '&lt;script&gt;alert(&quot;x &amp; &#39;y&#39;&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml('&'), '&amp;');
  assert.equal(escapeHtml("'"), '&#39;');
  assert.equal(escapeHtml('Café ☕'), 'Café ☕');
  assert.throws(() => escapeHtml(42));
  assert.equal(validateSafeText('Alder & Rye, "fresh" bread', { allowEmpty: false, minChars: 1, maxChars: 80 }).ok, true);
  assert.equal(validateSafeText('Café ☕', { allowEmpty: false, minChars: 1, maxChars: 80 }).ok, true);
  expectRefusal(validateSafeText(42), 'not_text');
  for (const [bad, code] of [
    ['', 'text_required'],
    ['x'.repeat(81), 'text_too_long'],
    ['Nice\u0000copy', 'control_character'],
    ['<script>alert(1)</script>', 'forbidden_markup'],
    ['javascript:alert(1)', 'forbidden_scheme'],
    ['onclick=alert(1)', 'forbidden_event_handler'],
    ['{{template}}', 'forbidden_template_syntax'],
    ['url(x)', 'forbidden_css_injection'],
    ['https://evil.example', 'forbidden_url_in_copy'],
    ['class="evil"', 'forbidden_class_syntax'],
    ['ghp_' + 'a'.repeat(24), 'secret_detected']
  ]) {
    const result = validateSafeText(bad, { allowEmpty: false, minChars: 0, maxChars: 80 });
    expectRefusal(result, code, 'safe text ' + code);
  }

  assert.equal(validateEmailAddress('hello@alder-rye.example').ok, true);
  assert.equal(validateEmailAddress('', { allowEmpty: true }).ok, true);
  expectRefusal(validateEmailAddress(''), 'email_required');
  expectRefusal(validateEmailAddress(42), 'invalid_email');
  expectRefusal(validateEmailAddress('not-an-email'), 'invalid_email');
  expectRefusal(validateEmailAddress('a@b.example\r\nBcc: x@y.example'), 'invalid_email');
  expectRefusal(validateEmailAddress('a..b@x.example'), 'invalid_email');
  expectRefusal(validateEmailAddress('a'.repeat(250) + '@x.example'), 'email_too_long');
  expectRefusal(validateEmailAddress('<a@x.example>'), 'invalid_email');
  expectRefusal(validateEmailAddress('ghp_' + 'a'.repeat(24) + '@x.example'), 'secret_detected');

  assert.deepEqual(URL_KINDS, ['route', 'fragment', 'mailto', 'worker-url', 'form-action', 'turnstile-script']);
  const validUrls = [
    ['route', '/'],
    ['route', '/index.html'],
    ['route', '/about/'],
    ['route', '/about/index.html'],
    ['route', '/services/'],
    ['route', '/contact/index.html'],
    ['fragment', '#main'],
    ['fragment', '#lo-0123456789ab'],
    ['mailto', 'mailto:hello@alder-rye.example'],
    ['worker-url', 'https://demo-form.acct.workers.dev'],
    ['form-action', 'https://demo-form.acct.workers.dev/submit'],
    ['turnstile-script', TURNSTILE_SCRIPT_URL]
  ];
  for (const [kind, value] of validUrls) {
    const result = validateUrl(value, { kind });
    assert.equal(result.ok, true, kind + ' should accept ' + value + ': ' + JSON.stringify(result.errors));
    assert.equal(result.value, value);
  }
  const invalidUrls = [
    ['unknown', '/', 'unsupported_url_kind'],
    ['route', '', 'invalid_url'],
    ['route', null, 'invalid_url'],
    ['route', '/about/?x=1', 'route_not_allowlisted'],
    ['route', '/about/#x', 'route_not_allowlisted'],
    ['route', '/../index.html', 'route_not_allowlisted'],
    ['route', '/About/', 'route_not_allowlisted'],
    ['route', 'https://evil.example/', 'route_not_allowlisted'],
    ['route', 'javascript:alert(1)', 'route_not_allowlisted'],
    ['route', '/ index.html', 'invalid_url_characters'],
    ['route', '/index.html"', 'invalid_url_characters'],
    ['route', '/index.html\\x', 'invalid_url_characters'],
    ['fragment', '#evil', 'invalid_fragment'],
    ['fragment', '#lo-xyz', 'invalid_fragment'],
    ['mailto', 'MAILTO:hello@alder-rye.example', 'invalid_mailto'],
    ['mailto', 'mailto:hello@alder-rye.example?subject=Hi', 'invalid_mailto'],
    ['mailto', 'mailto:hello@alder-rye.example#x', 'invalid_mailto'],
    ['mailto', 'mailto:a@alder-rye.example,b@northline.example', 'invalid_mailto'],
    ['mailto', 'mailto:not-an-email', 'invalid_mailto'],
    ['worker-url', 'http://demo-form.acct.workers.dev', 'invalid_worker_url'],
    ['worker-url', 'https://user:pass@demo-form.acct.workers.dev', 'invalid_worker_url'],
    ['worker-url', 'https://demo-form.acct.workers.dev:443', 'invalid_worker_url'],
    ['worker-url', 'https://demo-form.acct.workers.dev/submit', 'invalid_worker_url'],
    ['worker-url', 'https://-bad.acct.workers.dev', 'invalid_worker_url'],
    ['worker-url', 'https://a.b.c.workers.dev', 'invalid_worker_url'],
    ['worker-url', 'https://DEMO.acct.workers.dev', 'invalid_worker_url'],
    ['form-action', 'https://demo-form.acct.workers.dev', 'invalid_form_action'],
    ['form-action', 'https://demo-form.acct.workers.dev/other', 'invalid_form_action'],
    ['form-action', 'http://demo-form.acct.workers.dev/submit', 'invalid_form_action'],
    ['turnstile-script', 'https://evil.example/turnstile.js', 'invalid_turnstile_url'],
    ['route', '/' + 'a'.repeat(2050), 'url_too_long'],
    ['route', '/\u0000', 'invalid_url_characters'],
    ['route', 'ghp_' + 'a'.repeat(24), 'secret_detected']
  ];
  for (const [kind, value, code] of invalidUrls) {
    expectRefusal(validateUrl(value, { kind }), code, kind + ' ' + String(value).slice(0, 30));
  }

  assert.equal(validateContactFormAttachment(contactFormAttachment).ok, true);
  assert.equal(validateContactFormAttachment(contactFormAttachment, { path: 'x' }).value.workerUrl, contactFormAttachment.workerUrl);
  expectRefusal(validateContactFormAttachment(null), 'invalid_contact_form');
  expectRefusal(validateContactFormAttachment({ ...contactFormAttachment, extra: true }), 'unknown_contact_form_field');
  expectRefusal(validateContactFormAttachment({ sitekey: 'sitekey-12345678' }), 'worker_url_required');
  expectRefusal(validateContactFormAttachment({ workerUrl: 'https://demo-form.acct.workers.dev' }), 'sitekey_required');
  expectRefusal(validateContactFormAttachment({ ...contactFormAttachment, workerUrl: 'https://evil.example' }), 'invalid_worker_url');
  expectRefusal(validateContactFormAttachment({ ...contactFormAttachment, sitekey: 'short' }), 'invalid_sitekey');
  expectRefusal(validateContactFormAttachment({ ...contactFormAttachment, sitekey: 'bad key 12345' }), 'invalid_sitekey');
  expectRefusal(validateContactFormAttachment({ ...contactFormAttachment, sitekey: 'ghp_' + 'a'.repeat(24) }), 'secret_detected');

  assert.equal(ALLOWED_CLASSES.length, 47);
  assert.equal(new Set(ALLOWED_CLASSES).size, ALLOWED_CLASSES.length);
  assert.ok(ALLOWED_CLASSES.every(name => /^lo-[a-z0-9-]+$/.test(name)));
  assert.equal(validateClassTokens('lo-header lo-nav').ok, true);
  assert.deepEqual(validateClassTokens(['lo-header', 'lo-nav']).classes, ['lo-header', 'lo-nav']);
  expectRefusal(validateClassTokens(''), 'classes_required');
  expectRefusal(validateClassTokens('evil'), 'invalid_class_name');
  expectRefusal(validateClassTokens('lo-Header'), 'invalid_class_name');
  expectRefusal(validateClassTokens('lo-evil'), 'class_not_allowlisted');
  expectRefusal(validateClassTokens(['lo-header', 'lo-header']), 'duplicate_class');
  expectRefusal(validateClassTokens('<script>'), 'invalid_class_name');
  expectRefusal(validateClassTokens(42), 'invalid_classes');
  assert.equal(validateClassTokens('', { allowEmpty: true }).ok, true);

  assert.ok(SECRET_PATTERNS.length >= 5);
  const secretSample = {
    a: 'ghp_' + 'a'.repeat(24),
    b: { c: 'github_pat_' + 'b'.repeat(24) },
    d: 'Bearer ' + 'c'.repeat(24),
    e: '-----BEGIN RSA PRIVATE KEY-----',
    f: "client_secret: 'sample'",
    benign: 'sitekey-12345678 and scopeKey text'
  };
  const findings = scanSecrets(secretSample);
  assert.ok(findings.length >= 5);
  assert.ok(findings.every(finding => finding.code === 'secret_detected' && !JSON.stringify(finding).includes('ghp_') && !JSON.stringify(finding).includes('github_pat_')));
  expectRefusal(validateNoSecrets(secretSample), 'secret_detected');
  assert.equal(validateNoSecrets({ benign: 'scopeKey sitekey-12345678' }).ok, true);
  const safetyJson = JSON.stringify({
    fixture: moduleFixtures,
    assets: assetFixture,
    snapshot: contractSnapshot,
    sample: sampleHtml
  });
  assert.doesNotMatch(safetyJson, /gh[pousr]_[A-Za-z0-9]{20,}/);
  assert.doesNotMatch(safetyJson, /github_pat_[A-Za-z0-9_]{20,}/);
  assert.doesNotMatch(safetyJson, /-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  assert.doesNotMatch(safetyJson, /Bearer\s+[A-Za-z0-9._-]{20,}/);
  const emails = safetyJson.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}/g) ?? [];
  assert.ok(emails.length >= 3);
  for (const email of emails) assert.match(email, /\.example$/, 'fixtures must use fictional .example emails: ' + email);

  assert.equal(ALLOWED_HTML_TAGS.includes('script'), false);
  assert.equal(ALLOWED_HTML_TAGS.includes('img'), false);
  assert.equal(ALLOWED_HTML_TAGS.includes('iframe'), false);
  assert.equal(TURNSTILE_SCRIPT_TAG, '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>');
  assert.equal(FORM_SITEKEY_PATTERN.test('sitekey-12345678'), true);

  const htmlRefusal = (html, code, options = {}) => {
    expectRefusal(validateRenderedHtml(html, options), code, code);
  };
  htmlRefusal(sampleHtml.replace('</body>', '<script>alert(1)</script></body>'), 'script_not_allowed');
  htmlRefusal(sampleHtml.replace('</body>', '<img src="https://evil.example/a.png"></body>'), 'tag_not_allowed');
  htmlRefusal(sampleHtml.replace('</body>', '<iframe src="https://evil.example"></iframe></body>'), 'tag_not_allowed');
  htmlRefusal(sampleHtml.replace('</body>', '<object data="x"></object></body>'), 'tag_not_allowed');
  htmlRefusal(sampleHtml.replace('</body>', '<!-- comment --></body>'), 'html_comment_forbidden');
  htmlRefusal(sampleHtml.replace('</body>', ' '.repeat(40000) + '</body>'), 'html_too_large');
  htmlRefusal(sampleHtml.replace('</head>', '<base href="https://evil.example"></head>'), 'tag_not_allowed');
  htmlRefusal(sampleHtml.replace('<meta charset="utf-8">', ''), 'structure_required');
  htmlRefusal(sampleHtml.replace('<meta name="viewport" content="width=device-width,initial-scale=1">', ''), 'structure_required');
  htmlRefusal(sampleHtml.replace('<meta name="description" content="Alder &amp; Rye is a fictional neighborhood bakery.">', ''), 'structure_required');
  htmlRefusal(sampleHtml.replace('</body>', '<p>Bad & text</p></body>'), 'unescaped_text_ampersand');
  htmlRefusal(sampleHtml.replace('<h1 class="lo-heading">Slow meals, baked in the neighborhood</h1>', '<h1 class="lo-heading">A</h1><h1>B</h1>'), 'heading_order');
  htmlRefusal(sampleHtml.replace('<style>', '<style data-x="1">'), 'style_attributes_forbidden');
  htmlRefusal(sampleHtml.replace('</style>', '@import url(https://evil.example/x.css);</style>'), 'forbidden_at_import');
  htmlRefusal(sampleHtml.replace('</style>', ' .lo-x{background:url(https://evil.example/x.png)}</style>'), 'forbidden_url');
  htmlRefusal(sampleHtml.replace('</style>', ' .lo-x{color:red !important}</style>'), 'forbidden_important');
  htmlRefusal(sampleHtml.replace('Alder &amp; Rye is a fictional neighborhood bakery.</p>', 'Alder &amp; Rye ' + 'ghp_' + 'a'.repeat(24) + '</p>'), 'secret_detected');
  htmlRefusal(sampleHtml.replace('class="lo-header lo-header-centered"', 'class="lo-header lo-evil"'), 'class_not_allowlisted');
  htmlRefusal(sampleHtml.replace('href="mailto:hello@alder-rye.example"', 'href="javascript:alert(1)"'), 'route_not_allowlisted');
  htmlRefusal(sampleHtml.replace('data-lo-scope="lo-da0b06d46e73"', 'data-lo-scope="not-a-scope"'), 'invalid_scope_attribute');
  htmlRefusal(sampleHtml.replace('<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; script-src https://static.cloudflareinsights.com; connect-src &#39;self&#39; https://cloudflareinsights.com; base-uri &#39;none&#39;; form-action &#39;none&#39;">', ''), 'csp_meta_required');
  htmlRefusal(sampleHtml.replace('<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; script-src https://static.cloudflareinsights.com; connect-src &#39;self&#39; https://cloudflareinsights.com; base-uri &#39;none&#39;; form-action &#39;none&#39;">', '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; script-src &#39;self&#39; https://evil.example">'), 'csp_origin_not_allowed');
  htmlRefusal(sampleHtml.replace('</head>', '<meta http-equiv="refresh" content="0"></head>'), 'invalid_http_equiv');
  assert.equal(validateRenderedHtml(sampleHtml).ok, true);
  assert.equal(validateRenderedHtml(formSampleHtml, { contactForm: true }).ok, true);
  assert.equal(validateRenderedHtml(formSampleHtml, { contactForm: false, requireCsp: false }).ok, false);
});

test('module fixture format and fixture set cover all 14 variants with fictional safe data', () => {
  assert.equal(MODULE_FIXTURE_SCHEMA, 'launch-and-own/module-fixture-set');
  assert.equal(MODULE_FIXTURE_VERSION, 1);
  assert.equal(MODULE_FIXTURE_METADATA.caseCount, 14);
  assert.equal(MODULE_FIXTURE_FORMAT.collectionFields.length, 4);
  assert.equal(MODULE_FIXTURE_FORMAT.caseFields.length, 10);
  assert.equal(MODULE_FIXTURE_FORMAT.expectedFields.length, 7);
  assert.ok(MODULE_FIXTURE_FORMAT.rules.length >= 5);

  assert.deepEqual(validateModuleFixtureSet(moduleFixtures), { ok: true, errors: [] });
  assert.equal(moduleFixtures.v, 1);
  assert.equal(moduleFixtures.schema, MODULE_FIXTURE_SCHEMA);
  assert.equal(moduleFixtures.recordedAt, CONTRACT_DATE);
  assert.equal(moduleFixtures.cases.length, MODULE_IDS.length);
  assert.deepEqual(moduleFixtures.cases.map(entry => entry.moduleId).sort(), [...MODULE_IDS].sort());
  assert.equal(new Set(moduleFixtures.cases.map(entry => entry.id)).size, moduleFixtures.cases.length);
  assert.equal(moduleFixtureSetDigest(moduleFixtures), contractSnapshot.fixtureDigests['module-fixtures.json']);
  assert.equal(moduleFixtureSetDigest(moduleFixtures), nodeSha256(canonicalJson(moduleFixtures)));
  assert.ok(moduleFixtures.cases.some(entry => entry.preset === 'fieldnote'));
  assert.ok(moduleFixtures.cases.some(entry => entry.preset === 'signal'));
  for (const entry of moduleFixtures.cases) {
    assert.equal(validateModuleFixtureCase(entry, { path: entry.id }).ok, true, entry.id + ': ' + JSON.stringify(validateModuleFixtureCase(entry).errors));
    assert.equal(entry.instanceId, deriveInstanceId({ scopeKey: entry.scopeKey, slot: entry.slot, moduleId: entry.moduleId }));
    assert.equal(validateModuleProps(entry.moduleId, entry.props).ok, true);
    assert.equal(validateClassTokens(entry.expected.classes).ok, true);
    for (const url of entry.expected.urls) assert.equal(validateUrl(url.value, { kind: url.kind }).ok, true);
    assert.deepEqual(entry.expected.assets, []);
    assert.ok(PRESETS[entry.preset].supportedModuleIds.includes(entry.moduleId));
    assert.equal(validateNoSecrets(entry).ok, true);
  }

  const caseRefusal = (mutate, code) => {
    const entry = clone(moduleFixtures.cases[0]);
    mutate(entry);
    expectRefusal(validateModuleFixtureCase(entry), code);
  };
  caseRefusal(entry => { entry.extra = true; }, 'unknown_fixture_field');
  caseRefusal(entry => { delete entry.expected; }, 'missing_fixture_field');
  caseRefusal(entry => { entry.id = 'X'; }, 'invalid_fixture_id');
  caseRefusal(entry => { entry.moduleId = 'hero.missing'; }, 'unknown_module_id');
  caseRefusal(entry => { entry.preset = 'signal'; }, 'module_not_supported_by_preset');
  caseRefusal(entry => { entry.colorMode = 'sepia'; }, 'unsupported_color_mode');
  caseRefusal(entry => { entry.density = 'cozy'; }, 'unsupported_density');
  caseRefusal(entry => { entry.scopeKey = 'hello@example.com'; }, 'invalid_scope_key');
  caseRefusal(entry => { entry.slot = 'index:01'; }, 'slot_family_mismatch');
  caseRefusal(entry => { entry.slot = 'main'; }, 'invalid_slot');
  caseRefusal(entry => { entry.instanceId = 'lo-0123456789ab'; }, 'instance_id_mismatch');
  caseRefusal(entry => { entry.instanceId = 'bad'; }, 'invalid_instance_id');
  caseRefusal(entry => { entry.props.name = '<script>alert(1)</script>'; }, 'forbidden_markup');
  caseRefusal(entry => { entry.props.class = 'evil'; }, 'unknown_prop');
  caseRefusal(entry => { entry.props.extra = 'x'; }, 'unknown_prop');
  caseRefusal(entry => { entry.props.name = 42; }, 'name_invalid_type');
  caseRefusal(entry => { entry.props.name = 'Alder & Rye'; entry.expected.slot = 'footer'; }, 'expected_slot_mismatch');
  caseRefusal(entry => { entry.expected.landmark = 'main'; }, 'invalid_expected_landmark');
  caseRefusal(entry => { entry.expected.headingLevel = 1; }, 'invalid_expected_heading');
  caseRefusal(entry => { entry.expected.classes = ['lo-header', 'evil']; }, 'invalid_class_name');
  caseRefusal(entry => { entry.expected.classes = ['lo-header', 'lo-evil']; }, 'class_not_allowlisted');
  caseRefusal(entry => { entry.expected.classes = []; }, 'classes_required');
  caseRefusal(entry => { entry.expected.urls = [{ value: 'javascript:alert(1)', kind: 'route' }]; }, 'route_not_allowlisted');
  caseRefusal(entry => { entry.expected.urls = [{ value: '/', kind: 'bad' }]; }, 'unsupported_url_kind');
  caseRefusal(entry => { entry.expected.urls = [{ value: '/', kind: 'route', extra: true }]; }, 'unknown_expected_url_field');
  caseRefusal(entry => { entry.expected.urls = [{ value: '/' }]; }, 'invalid_expected_url');
  caseRefusal(entry => { entry.expected.boundProps = ['name', 'extra']; }, 'bound_props_mismatch');
  caseRefusal(entry => { entry.expected.assets = ['/assets/x.png']; }, 'fixture_assets_not_allowed');
  caseRefusal(entry => { entry.expected.unknown = true; }, 'unknown_expected_field');
  caseRefusal(entry => { delete entry.expected.assets; }, 'missing_expected_field');
  const directCase = moduleFixtures.cases.find(entry => entry.moduleId === 'contact.direct');
  const badEmailCase = clone(directCase);
  badEmailCase.props.contactEmail = 'hello@real-business.com';
  expectRefusal(validateModuleFixtureCase(badEmailCase), 'fixture_email_not_fictional');
  const formCase = moduleFixtures.cases.find(entry => entry.moduleId === 'contact.form');
  const badFormCase = clone(formCase);
  delete badFormCase.props.contactForm;
  delete badFormCase.expected.boundProps[1];
  expectRefusal(validateModuleFixtureCase(badFormCase), 'contact_form_required');
  const secretCase = clone(moduleFixtures.cases[0]);
  secretCase.props.name = 'ghp_' + 'a'.repeat(24);
  expectRefusal(validateModuleFixtureCase(secretCase), 'secret_detected');

  const setRefusal = (mutate, code) => {
    const documentCopy = clone(moduleFixtures);
    mutate(documentCopy);
    expectRefusal(validateModuleFixtureSet(documentCopy), code);
  };
  setRefusal(set => { set.v = 2; }, 'invalid_fixture_set_version');
  setRefusal(set => { set.schema = 'wrong'; }, 'invalid_fixture_set_schema');
  setRefusal(set => { set.recordedAt = 'today'; }, 'invalid_fixture_set_date');
  setRefusal(set => { set.cases.pop(); }, 'module_count_mismatch');
  setRefusal(set => { set.cases.pop(); }, 'missing_module_fixture');
  setRefusal(set => { set.cases[1].id = set.cases[0].id; }, 'duplicate_fixture_id');
  setRefusal(set => { set.cases[1].moduleId = set.cases[0].moduleId; }, 'duplicate_fixture_module');
  setRefusal(set => { set.extra = true; }, 'unknown_fixture_set_field');
  setRefusal(set => { delete set.recordedAt; }, 'missing_fixture_set_field');
});

test('CI gate commands, package scopes and owner review plan digest are agreed and verified', () => {
  assert.equal(CI_GATE_COMMANDS.length, 8);
  assert.equal(new Set(CI_GATE_COMMANDS.map(entry => entry.id)).size, CI_GATE_COMMANDS.length);
  const commands = CI_GATE_COMMANDS.map(entry => entry.command);
  for (const expected of [
    'node --test tests/ws1-baseline-check.mjs',
    'node --test tests/ws1-read-check.mjs',
    'node --test tests/ws2-define-check.mjs',
    'node --test tests/ws3-define-check.mjs',
    'npm test',
    'npm run qa:distribution',
    'npm run preflight:onboarding',
    'node --check onboarding/worker.mjs'
  ]) {
    assert.ok(commands.includes(expected), 'missing CI gate command ' + expected);
    assert.ok(doc.includes(expected), 'doc missing CI gate command ' + expected);
  }
  for (const entry of CI_GATE_COMMANDS) {
    assert.equal(entry.required, true);
    assert.ok(entry.evidence.length > 10);
    if (entry.command.startsWith('node --test ')) {
      assert.equal(existsSync(join(ROOT, entry.command.slice('node --test '.length))), true, entry.command);
    }
  }
  assert.ok(CI_GATE_POLICY.runtime.includes('install-free'));
  assert.match(CI_GATE_POLICY.futureImplementationRule, /owner-approved/);
  for (const line of ['npm test', 'npm run qa:distribution', 'npm run preflight:onboarding', 'node --check onboarding/worker.mjs']) {
    assert.ok(workflow.includes('- run: ' + line), 'workflow missing existing gate ' + line);
  }
  assert.equal(packageJson.scripts.test.includes('tests/*-check.mjs'), true);
  assert.equal(typeof packageJson.scripts['qa:distribution'], 'string');
  assert.equal(typeof packageJson.scripts['preflight:onboarding'], 'string');

  assert.equal(PACKAGE_SCOPES.schema, 'launch-and-own/package-scopes');
  assert.equal(PACKAGE_SCOPES.version, 1);
  assert.equal(PACKAGE_SCOPES.noWorkspacesOrRuntimeDependencies, true);
  const scopeById = Object.fromEntries(PACKAGE_SCOPES.scopes.map(scope => [scope.id, scope]));
  for (const id of ['design-contract', 'design-renderer', 'node-export-adapter', 'consumer-integration', 'legacy-v1-renderers', 'publishing-and-provisioning']) {
    assert.ok(scopeById[id], 'missing package scope ' + id);
    assert.ok(scopeById[id].allowedImports.length >= 1);
    assert.ok(scopeById[id].forbiddenImports.length >= 1);
  }
  for (const directory of scopeById['design-contract'].directories) {
    assert.equal(existsSync(join(ROOT, directory)), true, 'contract directory missing: ' + directory);
  }
  assert.match(scopeById['design-contract'].runtime, /zero-dependency pure ESM/);
  assert.equal(scopeById['design-renderer'].status, 'not-implemented-until-owner-approval');
  assert.equal(scopeById['node-export-adapter'].status, 'not-implemented-until-owner-approval');
  assert.equal(scopeById['consumer-integration'].status, 'not-edited-by-ws3');
  assert.equal(scopeById['legacy-v1-renderers'].status, 'frozen-legacy-unchanged');
  assert.equal(scopeById['publishing-and-provisioning'].status, 'single-publishing-path-unchanged');
  assert.equal(existsSync(join(ROOT, 'src/design-renderer')), false, 'design renderer must not exist before approval');
  assert.equal(Object.hasOwn(packageJson, 'workspaces'), false);

  assert.equal(PLAN_DESCRIPTOR_SCHEMA, 'launch-and-own/ws3-plan');
  assert.equal(PLAN_DESCRIPTOR_VERSION, 1);
  assert.deepEqual(buildPlanDescriptor(), buildPlanDescriptor());
  const planDigest = computePlanDigest();
  assert.equal(planDigest, contractSnapshot.digests.planDigest);
  assert.equal(planDigest, nodeSha256(canonicalJson(buildPlanDescriptor())));
  assert.deepEqual(computeContractDigests(), contractSnapshot.digests);
  for (const [key, value] of Object.entries(contractSnapshot.digests)) {
    assert.match(value, /^[a-f0-9]{64}$/, 'snapshot digest ' + key);
  }

  const artifactDigests = Object.fromEntries(OWNER_REVIEW_CONTRACT.reviewArtifacts.map(artifact => [
    artifact.id,
    nodeSha256(text(artifact.path))
  ]));
  const approvedRecord = {
    reviewer: 'Fixture Owner',
    role: 'Repository owner',
    decision: 'approved',
    recordedAt: CONTRACT_DATE,
    planDigest,
    artifacts: OWNER_REVIEW_CONTRACT.reviewArtifacts.map(artifact => ({
      id: artifact.id,
      path: artifact.path,
      digest: artifactDigests[artifact.id]
    })),
    notes: 'Owner-reviewed design/ADR, WS2-DEFINE, WS3-DEFINE and exact plan digest.'
  };
  const verified = verifyOwnerReview(approvedRecord, { expectedPlanDigest: planDigest, expectedArtifacts: artifactDigests });
  assert.deepEqual(verified, { ok: true, status: 'approved-plan-verified', planDigest, errors: [] });
  assert.equal(verifyOwnerReview(approvedRecord).ok, true);

  const reviewRefusal = (mutate, code, options = { expectedPlanDigest: planDigest, expectedArtifacts: artifactDigests }) => {
    const record = clone(approvedRecord);
    mutate(record);
    expectRefusal(verifyOwnerReview(record, options), code);
  };
  reviewRefusal(record => { record.planDigest = '0'.repeat(64); }, 'stale_or_substituted_plan_digest');
  reviewRefusal(record => { record.planDigest = planDigest.slice(0, 32); }, 'invalid_plan_digest');
  reviewRefusal(record => { record.decision = 'changes-requested'; }, 'owner_not_approved', {});
  reviewRefusal(record => { record.decision = 'rejected'; }, 'owner_not_approved', {});
  reviewRefusal(record => { record.decision = 'maybe'; }, 'invalid_review_decision', {});
  reviewRefusal(record => { delete record.reviewer; }, 'missing_review_field');
  reviewRefusal(record => { record.reviewer = '<b>Owner</b>'; }, 'forbidden_markup');
  reviewRefusal(record => { record.notes = 'ghp_' + 'a'.repeat(24); }, 'secret_detected');
  reviewRefusal(record => { record.extra = true; }, 'unknown_review_field');
  reviewRefusal(record => { record.recordedAt = 'yesterday'; }, 'invalid_review_date');
  reviewRefusal(record => { record.artifacts.pop(); }, 'review_artifact_count_mismatch');
  reviewRefusal(record => { record.artifacts.pop(); }, 'missing_review_artifact');
  reviewRefusal(record => { record.artifacts[0].id = 'UNKNOWN'; }, 'unknown_review_artifact');
  reviewRefusal(record => { record.artifacts[0].path = 'docs/other.md'; }, 'review_artifact_path_mismatch');
  reviewRefusal(record => { record.artifacts[0].digest = 'f'.repeat(64); }, 'stale_or_substituted_artifact_digest');
  reviewRefusal(record => { record.artifacts[0].digest = 'short'; }, 'invalid_artifact_digest');
  reviewRefusal(record => { record.artifacts[1].id = record.artifacts[0].id; }, 'duplicate_review_artifact');
  reviewRefusal(record => { record.artifacts[0].extra = true; }, 'unknown_review_artifact_field');
  reviewRefusal(record => { record.artifacts = 'not-array'; }, 'invalid_review_artifacts');
  expectRefusal(verifyOwnerReview(null), 'invalid_owner_review');
  expectRefusal(verifyOwnerReview(approvedRecord, { expectedPlanDigest: 'f'.repeat(64), expectedArtifacts: artifactDigests }), 'stale_or_substituted_plan_digest');
  expectRefusal(verifyOwnerReview(approvedRecord, { expectedPlanDigest: planDigest, expectedArtifacts: { ...artifactDigests, 'ADR-WS1-READ-001': 'f'.repeat(64) } }), 'stale_or_substituted_artifact_digest');
  expectRefusal(verifyOwnerReview(approvedRecord, { expectedPlanDigest: planDigest, expectedArtifacts: { ...artifactDigests, 'WS3-DEFINE': undefined } }), 'stale_or_substituted_artifact_digest');

  let callbackCalls = 0;
  const callbackRecord = clone(approvedRecord);
  callbackRecord.onApprove = () => { callbackCalls += 1; };
  expectRefusal(verifyOwnerReview(callbackRecord, { expectedPlanDigest: planDigest, expectedArtifacts: artifactDigests }), 'unknown_review_field');
  assert.equal(callbackCalls, 0, 'owner review verification must never invoke callbacks');
  const before = JSON.stringify(approvedRecord);
  verifyOwnerReview(approvedRecord, { expectedPlanDigest: planDigest, expectedArtifacts: artifactDigests });
  assert.equal(JSON.stringify(approvedRecord), before);
});

test('documentation records contracts, boundaries, fixtures, commands and owner gate', () => {
  assert.match(doc, /^# WS3/m);
  assert.match(doc, /proposed/i);
  assert.match(doc, /awaiting owner approval/i);
  assert.ok(doc.includes('issues/313'));
  assert.ok(doc.includes('issues/318'));
  assert.ok(doc.includes('src/ws3-define'));
  assert.ok(doc.includes('tests/ws3-define-check.mjs'));
  for (const name of REQUIRED_FIXTURES) assert.ok(doc.includes(name), 'doc missing fixture ' + name);
  for (const moduleId of MODULE_IDS) assert.ok(doc.includes(moduleId), 'doc missing module id ' + moduleId);
  const docFlat = doc.replace(/\s+/g, ' ').toLowerCase();
  for (const token of [
    'typed props', 'manifest', 'dependencies', 'deterministic', 'static routing', 'shell slots',
    'asset rights', 'rights/status', 'escaped content', 'validated URLs', 'arbitrary HTML', 'JS',
    'classes', 'secrets', 'CI gate commands', 'module fixture format', 'package scopes',
    'plan digest', 'owner review', 'render contract', 'export contract', 'no implementation',
    'shared files', 'not edited', 'WS1-READ', 'ADR-WS1-READ-001', 'WS2-DEFINE',
    'node --test tests/ws3-define-check.mjs', 'assets_disabled', 'validateRenderedHtml',
    'validateScopedCss', 'stale_or_substituted_plan_digest', 'PACKAGE_SCOPES', 'CI_GATE_COMMANDS',
    'MODULE_PROP_SCHEMAS', 'DESIGN_MANIFEST', 'SHELL_SLOTS', 'ASSET_RIGHTS_CONTRACT',
    'OWNER_REVIEW_CONTRACT', 'escapeHtml', 'ALLOWED_CLASSES', 'validateUrl', 'validateDesignManifest',
    'checkSpecDependencies', 'buildRenderPlan', 'validateRenderResult', 'buildExportManifest',
    'validateExportManifest'
  ]) {
    assert.ok(docFlat.includes(token.toLowerCase()), 'doc missing ' + token);
  }
});
