// WS11 registry/schema/asset/test convention confirmation (hub #313).
//
// Probes the live M2 contracts to confirm the accepted conventions before any
// M3 variant work begins. Pure ESM: no Node built-ins, filesystem, network or
// callbacks. Repository file/CI evidence is passed in from the Node adapter.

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
  WS11_CONVENTIONS,
  WS11_CONVENTIONS_REPORT_SCHEMA,
  WS11_CONVENTIONS_REPORT_VERSION,
  WS11_FOUNDATION_VARIANT_IDS,
  WS11_REPOSITORY_EVIDENCE_SCHEMA,
  WS11_REPOSITORY_EVIDENCE_VERSION
} from './contract.mjs';
import { WS11_PLANNED_VARIANT_IDS } from './variants.mjs';

function firstErrorKeys(result) {
  const first = Array.isArray(result?.errors) ? result.errors[0] : null;
  return first && typeof first === 'object' ? Object.keys(first).sort() : [];
}

export function collectM2ConventionObservations() {
  const defaultRegistry = ws5.DEFAULT_MODULE_REGISTRY;
  const ws7Registry = ws7.WS7_MODULE_REGISTRY;
  const ws8Registry = ws8.WS8_MODULE_REGISTRY;
  const faqDescriptor = ws8Registry.get('faq.accordion');
  const validFaqProps = {
    items: [{ question: 'What are your hours?', answer: 'Fixture answer: weekdays by appointment.' }]
  };
  const validFaqCheck = ws5.validateSchemaValue(faqDescriptor.propSchema, validFaqProps, {
    path: 'props',
    context: { moduleId: 'faq.accordion' }
  });
  const missingFaqCheck = ws5.validateSchemaValue(faqDescriptor.propSchema, {}, { path: 'props' });
  const unknownFaqCheck = ws5.validateSchemaValue(faqDescriptor.propSchema, {
    ...validFaqProps,
    extra: 'not allowed'
  }, { path: 'props' });
  const fakeSecret = 'ghp_' + 'a'.repeat(24);
  const secretCheck = ws3.validateSafeText(fakeSecret, { path: 'probe' });
  const markupCheck = ws3.validateSafeText('<script>alert(1)</script>', { path: 'probe' });
  const ws8Valid = ws8.validateWs8ModuleProps('faq.accordion', validFaqProps);
  const ws8Unknown = ws8.validateWs8ModuleProps('faq.accordion', { ...validFaqProps, extra: true });
  const media = ws4.renderMedia({
    alt: 'Fixture CSS-only visual panel',
    label: 'Fixture label',
    caption: 'Fixture caption for conventions.'
  });
  const recorder = ws6.createLocalAssetRecorder();
  const assetRecord = recorder.record({
    page: 'index',
    slot: 'index:01',
    instanceId: 'lo-000000000000',
    alt: 'Fixture CSS-only visual panel'
  });
  const admitResult = ws3.admitAssets([]);
  const requiredCommands = ws10.WS10_REQUIRED_CHECK_COMMANDS.map(entry => entry.command);
  return {
    registry: {
      defaultSchema: defaultRegistry.schema,
      defaultVersion: defaultRegistry.version,
      defaultContractVersion: defaultRegistry.contractVersion,
      defaultId: defaultRegistry.id,
      defaultModuleCount: defaultRegistry.modules.length,
      builtInCount: ws5.BUILT_IN_MODULES.length,
      defaultModuleIds: [...defaultRegistry.moduleIds],
      defaultRegistryValid: ws5.validateModuleRegistry(defaultRegistry).ok,
      ws7RegistryId: ws7Registry.id,
      ws7ModuleCount: ws7Registry.modules.length,
      ws7ModuleIds: [...ws7Registry.moduleIds],
      ws8RegistryId: ws8Registry.id,
      ws8ModuleCount: ws8Registry.modules.length,
      ws8ModuleIds: [...ws8Registry.moduleIds],
      defaultRegistryIdsContainPlanned: WS11_PLANNED_VARIANT_IDS.filter(id => defaultRegistry.has(id)),
      defaultContainsFoundation: WS11_FOUNDATION_VARIANT_IDS.filter(id => defaultRegistry.has(id)),
      descriptorApiType: typeof ws5.defineModuleDescriptor,
      registryApiType: typeof ws5.extendModuleRegistry
    },
    schema: {
      typedSchemaSchema: ws5.TYPED_SCHEMA_SCHEMA,
      typedSchemaVersion: ws5.TYPED_SCHEMA_VERSION,
      fieldTypeIds: [...ws5.FIELD_TYPE_IDS],
      fieldTypesPresent: Object.keys(ws5.FIELD_TYPES),
      supportedSpecVersions: Object.keys(ws5.SUPPORTED_SPEC_VERSIONS).map(Number),
      markupRejected: markupCheck.ok === false && markupCheck.errors.some(entry => entry.code === 'forbidden_markup'),
      secretRejected: secretCheck.ok === false && secretCheck.errors.some(entry => entry.code === 'secret_detected'),
      secretRedacted: !secretCheck.errors.some(entry => JSON.stringify(entry).includes(fakeSecret)),
      validPropsAccepted: validFaqCheck.ok === true,
      unknownPropsRefused: unknownFaqCheck.ok === false,
      missingRequiredRefused: missingFaqCheck.ok === false,
      errorKeys: firstErrorKeys(missingFaqCheck),
      ws8PropsAccepted: ws8Valid.ok === true,
      ws8UnknownPropsRefused: ws8Unknown.ok === false,
      legacySpecStillSupported: ws5.SUPPORTED_SPEC_VERSIONS[1] === 'legacy-passthrough',
      typedSpecStillSupported: ws5.SUPPORTED_SPEC_VERSIONS[2] === 'typed-validated'
    },
    assets: {
      ws2AssetRulesEnabled: ws2.ASSET_RULES.enabled,
      ws2AssetRulesStatus: ws2.ASSET_RULES.status,
      assetContractSchema: ws3.ASSET_RIGHTS_CONTRACT.schema,
      assetContractVersion: ws3.ASSET_RIGHTS_CONTRACT.version,
      assetPipelineEnabled: ws3.ASSET_RIGHTS_CONTRACT.pipeline.enabled,
      admitAssetsOk: admitResult.ok,
      admitAssetsCodes: admitResult.errors.map(entry => entry.code),
      allowedTagsIncludeImg: ws3.ALLOWED_HTML_TAGS.includes('img'),
      allowedTagsIncludePicture: ws3.ALLOWED_HTML_TAGS.includes('picture'),
      allowedTagsIncludeScript: ws3.ALLOWED_HTML_TAGS.includes('script'),
      allowedTagsIncludeLink: ws3.ALLOWED_HTML_TAGS.includes('link'),
      allowedTagsIncludeVideo: ws3.ALLOWED_HTML_TAGS.includes('video'),
      mediaHasImg: media.includes('<img'),
      mediaHasSrc: /\bsrc\s*=/.test(media),
      mediaHasRoleRegion: media.includes('role="region"'),
      mediaHasAriaLabel: media.includes('aria-label="Fixture CSS-only visual panel"'),
      assetRecordRemote: assetRecord.remote,
      assetRecordSrc: assetRecord.src,
      assetRecordFile: assetRecord.file,
      assetRecordNetworkRequired: assetRecord.networkRequired,
      assetRecordKind: assetRecord.kind
    },
    tests: {
      requiredCommands,
      hasRootTest: requiredCommands.includes('npm test'),
      hasDistributionGate: requiredCommands.includes('npm run qa:distribution'),
      hasPackageSuite: requiredCommands.includes('npm --prefix packages/site-spec test'),
      hasBrowserEvidenceTest: requiredCommands.includes('node --test packages/site-spec/test/ws9-compose/browser-evidence.test.mjs'),
      liveBrowserOptional: ws10.WS10_REQUIRED_CHECK_COMMANDS.some(entry =>
        entry.id === 'ws9-browser-evidence-live' && entry.required === false),
      ws9ViewportWidths: ws9.WS9_VIEWPORTS.map(viewport => viewport.width)
    }
  };
}

function check(id, ok, detail) {
  return Object.freeze({ id, ok: Boolean(ok), detail });
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function confirmM2Conventions(
  observations = collectM2ConventionObservations(),
  repository = null
) {
  const observed = observations && typeof observations === 'object' ? observations : {};
  const registry = observed.registry ?? {};
  const schema = observed.schema ?? {};
  const assets = observed.assets ?? {};
  const tests = observed.tests ?? {};

  const registryChecks = [
    check('registry.default-schema-version', registry.defaultSchema === 'launch-and-own/module-registry' &&
      registry.defaultVersion === 1 && registry.defaultContractVersion === 1,
    'Default registry schema/version matches WS5 v1'),
    check('registry.default-frozen-count', registry.defaultModuleCount === 14 && registry.builtInCount === 14 &&
      registry.defaultRegistryValid === true && registry.defaultId === 'launch-and-own/default-registry',
    'Default registry stays frozen and valid at 14 built-in modules'),
    check('registry.default-has-no-m3-variants', Array.isArray(registry.defaultRegistryIdsContainPlanned) &&
      registry.defaultRegistryIdsContainPlanned.length === 0,
    'Frozen default registry contains none of the 25 planned M3 variants'),
    check('registry.ws7-five', registry.ws7ModuleCount === 5 &&
      sameJson(registry.ws7ModuleIds, ['navigation.classic', 'footer.simple', 'hero.split', 'about.split-story', 'services.icon-grid']),
    'WS7 registry owns exactly its five foundation variants'),
    check('registry.ws8-extends-default', registry.ws8ModuleCount === 19 &&
      ['cta.banner', 'faq.accordion', 'testimonials.quote-grid', 'gallery.grid', 'contact.contact-details']
        .every(id => registry.ws8ModuleIds?.includes(id)),
    'WS8 registry extends the frozen 14 with its five foundation content variants'),
    check('registry.registration-apis', registry.descriptorApiType === 'function' && registry.registryApiType === 'function',
      'defineModuleDescriptor and extendModuleRegistry are available for explicit slice registries')
  ];

  const schemaChecks = [
    check('schema.typed-schema-v1', schema.typedSchemaSchema === 'launch-and-own/typed-schema' &&
      schema.typedSchemaVersion === 1,
    'Typed schema contract stays version 1'),
    check('schema.field-types', sameJson(schema.fieldTypeIds, ['text', 'textArray', 'email', 'contactForm', 'boolean', 'enum', 'objectList']) &&
      sameJson(schema.fieldTypesPresent, schema.fieldTypeIds),
    'WS5 closed field types are confirmed unchanged'),
    check('schema.spec-versions', sameJson(schema.supportedSpecVersions, [1, 2]) &&
      schema.legacySpecStillSupported === true && schema.typedSpecStillSupported === true,
    'Spec v1 legacy passthrough and v2 typed validation stay unchanged'),
    check('schema.safe-text-refusals', schema.markupRejected === true && schema.secretRejected === true &&
      schema.secretRedacted === true,
    'Safe text rejects markup and secrets and redacts diagnostic values'),
    check('schema.module-props-validation', schema.validPropsAccepted === true &&
      schema.unknownPropsRefused === true && schema.missingRequiredRefused === true,
    'Typed schema accepts valid module props and refuses unknown or missing required props'),
    check('schema.descriptive-errors', Array.isArray(schema.errorKeys) &&
      ['code', 'path'].every(key => schema.errorKeys.includes(key)),
    'Validation errors carry structured code and path fields'),
    check('schema.ws8-binding-layer', schema.ws8PropsAccepted === true && schema.ws8UnknownPropsRefused === true,
    'WS8 module-level prop validation reuses the WS5 typed schema')
  ];

  const assetChecks = [
    check('assets.pipeline-disabled', assets.ws2AssetRulesEnabled === false &&
      assets.ws2AssetRulesStatus === 'disabled-pending-asset-contract' &&
      assets.assetPipelineEnabled === false &&
      assets.assetContractVersion === 1 && assets.assetContractSchema === 'launch-and-own/asset-rights',
    'Uploaded/remote asset pipeline stays disabled at contract version 1'),
    check('assets.admit-refused', assets.admitAssetsOk === false &&
      Array.isArray(assets.admitAssetsCodes) && assets.admitAssetsCodes.includes('assets_disabled'),
    'admitAssets always refuses while the asset pipeline is disabled'),
    check('assets.no-media-tags', assets.allowedTagsIncludeImg === false &&
      assets.allowedTagsIncludePicture === false && assets.allowedTagsIncludeScript === false &&
      assets.allowedTagsIncludeLink === false && assets.allowedTagsIncludeVideo === false,
    'Frozen HTML allowlist excludes img, picture, script, link and video'),
    check('assets.css-only-media', assets.mediaHasImg === false && assets.mediaHasSrc === false &&
      assets.mediaHasRoleRegion === true && assets.mediaHasAriaLabel === true,
    'WS4 renderMedia emits a labelled CSS-only local frame with no img or src'),
    check('assets.local-asset-record', assets.assetRecordRemote === false &&
      assets.assetRecordSrc === null && assets.assetRecordFile === null &&
      assets.assetRecordNetworkRequired === false && assets.assetRecordKind === 'css-only-responsive-frame',
    'WS6 local asset records stay network-free CSS-only frames')
  ];

  const testChecks = [
    check('tests.required-commands', tests.hasRootTest === true && tests.hasDistributionGate === true &&
      tests.hasPackageSuite === true && tests.hasBrowserEvidenceTest === true,
    'Accepted verification commands include npm test, distribution gate, package suite and browser-evidence test'),
    check('tests.browser-optional', tests.liveBrowserOptional === true,
    'Live Chromium rerun remains an optional separate command'),
    check('tests.viewports', sameJson(tests.ws9ViewportWidths, [375, 768, 1440]),
    'Accepted responsive evidence viewports are 375, 768 and 1440')
  ];

  const sections = {
    registry: { ok: registryChecks.every(entry => entry.ok), checks: registryChecks },
    schema: { ok: schemaChecks.every(entry => entry.ok), checks: schemaChecks },
    assets: { ok: assetChecks.every(entry => entry.ok), checks: assetChecks },
    tests: { ok: testChecks.every(entry => entry.ok), checks: testChecks }
  };

  let repositorySection;
  if (repository === null || repository === undefined) {
    repositorySection = {
      ok: true,
      status: 'not-provided-pure-core',
      checks: [],
      checkCount: 0,
      failed: 0
    };
  } else {
    const repoChecks = [];
    const evidenceOk = repository.schema === WS11_REPOSITORY_EVIDENCE_SCHEMA &&
      repository.version === WS11_REPOSITORY_EVIDENCE_VERSION &&
      Array.isArray(repository.checks);
    repoChecks.push(check('repository.evidence-shape', evidenceOk,
      'Repository evidence uses the WS11 evidence schema/version with checks'));
    if (Array.isArray(repository.checks)) {
      for (const entry of repository.checks) {
        repoChecks.push(check('repository.' + (entry?.id ?? 'unknown'), entry?.ok === true, entry?.detail ?? 'Repository evidence check'));
      }
    }
    repositorySection = {
      ok: repoChecks.every(entry => entry.ok),
      status: repoChecks.every(entry => entry.ok) ? 'confirmed' : 'failed',
      checks: repoChecks,
      checkCount: repoChecks.length,
      failed: repoChecks.filter(entry => !entry.ok).length
    };
  }
  sections.repository = repositorySection;

  const allSections = Object.values(sections);
  const checks = [];
  for (const [sectionName, section] of Object.entries(sections)) {
    for (const entry of section.checks) checks.push({ section: sectionName, ...entry });
  }
  const failedChecks = allSections.reduce((total, section) => total + section.checks.filter(entry => !entry.ok).length, 0);
  const errors = checks.filter(entry => !entry.ok).map(entry => ({
    code: 'convention_check_failed',
    path: entry.id,
    message: entry.detail
  }));
  const ok = allSections.every(section => section.ok);
  return Object.freeze({
    schema: WS11_CONVENTIONS_REPORT_SCHEMA,
    version: WS11_CONVENTIONS_REPORT_VERSION,
    ok,
    status: ok ? 'conventions-confirmed' : 'refused',
    contract: WS11_CONVENTIONS,
    sections: Object.freeze(Object.fromEntries(Object.entries(sections).map(([name, section]) => [name, Object.freeze({
      ok: section.ok,
      status: section.status ?? (section.ok ? 'confirmed' : 'failed'),
      checkCount: section.checks.length,
      failed: section.checks.filter(entry => !entry.ok).length,
      checks: Object.freeze(section.checks)
    })]))),
    checks: Object.freeze(checks.map(entry => Object.freeze(entry))),
    errors: Object.freeze(errors),
    summary: Object.freeze({
      sectionCount: Object.keys(sections).length,
      checkCount: checks.length,
      failed: errors.length,
      registryChecks: registryChecks.length,
      schemaChecks: schemaChecks.length,
      assetChecks: assetChecks.length,
      testChecks: testChecks.length,
      repositoryChecks: repoChecksLength(repositorySection)
    })
  });
}

function repoChecksLength(section) {
  return section.checks.length;
}
