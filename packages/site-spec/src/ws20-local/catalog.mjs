// WS20 local module catalog and machine-readable registry (M4 hub #313).
//
// Pure deterministic data listing all 35 reconciled variants with version,
// schema, props, fixture cases, device widths, brand controls, generated
// preview config, WS18 industry presets and WS19 page composition metadata.
// Machine-readable for AI tools; no executable content, no paid or live services.

import {
  WS20_BUNDLED_FIXTURE_DATA,
  WS20_BUNDLED_FIXTURE_PATHS,
  ws17,
  ws18,
  ws19
} from './repository.mjs';
import {
  WS20_AI_GUIDE_SCHEMA,
  WS20_AI_GUIDE_VERSION,
  WS20_BREAKPOINTS,
  WS20_CATALOG_NOTICE,
  WS20_CATALOG_SCHEMA,
  WS20_CATALOG_VERSION,
  WS20_CONTRACT,
  WS20_DEVICE_WIDTHS,
  WS20_MODULE_PREVIEW_POLICY,
  WS20_REGISTRY_SCHEMA,
  WS20_REGISTRY_VERSION,
  WS20_SECURITY_POLICY,
  WS20_SNAPSHOT_NOTICE
} from './contract.mjs';
import { buildWs20BrandControls } from './brand.mjs';
import {
  buildWs20PreviewConfig
} from './preview.mjs';
import { validateWs20PreviewConfig } from './validation.mjs';
import {
  Ws20LocalError,
  checkOptions,
  cloneJson,
  digestCanonical,
  freezeDeep,
  makeError
} from './shared.mjs';

function buildVariants(fixtureSet, fixtureCheck) {
  const casesByVariant = new Map(ws17.WS17_VARIANT_IDS.map(id => [id, []]));
  for (const entry of fixtureCheck.cases) {
    if (casesByVariant.has(entry.moduleId)) casesByVariant.get(entry.moduleId).push(entry);
  }
  return ws17.WS17_VARIANT_IDS.map(moduleId => {
    const manifest = ws17.buildWs17VariantManifest(moduleId);
    const described = ws17.describeWs17Descriptor(moduleId);
    const propSchema = cloneJson(manifest.propSchema, 'propSchema');
    const fields = propSchema.fields;
    const fieldNames = [...propSchema.fieldNames];
    const requiredFields = fieldNames.filter(name => fields[name]?.required === true);
    const optionalFields = fieldNames.filter(name => fields[name]?.required !== true);
    const manifestCases = casesByVariant.get(moduleId) ?? [];
    if (manifestCases.length !== 2) {
      throw new Ws20LocalError('missing_variant_fixture', 'Each variant requires both preset fixture cases: ' + moduleId);
    }
    const cases = manifestCases.map(entry => ({
      id: entry.id,
      moduleId: entry.moduleId,
      preset: entry.preset,
      colorMode: entry.colorMode,
      density: entry.density,
      props: cloneJson(entry.props, 'fixture props'),
      previewPath: 'modules/' + moduleId + '/' + entry.preset + '/index.html'
    }));
    return {
      id: manifest.id,
      family: manifest.family,
      variant: manifest.variant,
      kind: manifest.kind,
      shellSlot: manifest.shellSlot,
      order: manifest.order,
      label: manifest.label,
      description: manifest.description,
      library: manifest.library,
      streamId: manifest.streamId,
      sourceDir: manifest.sourceDir,
      foundation: manifest.foundation === true,
      version: manifest.version,
      contractVersion: manifest.contractVersion,
      descriptorVersion: described?.descriptorVersion ?? 1,
      schemaVersion: manifest.schemaVersion,
      propsMode: manifest.propsMode,
      defaultPage: manifest.defaultPage,
      bindings: [...manifest.bindings],
      presetSupport: [...manifest.presetSupport],
      requires: cloneJson(manifest.requires, 'requires'),
      dependencies: cloneJson(manifest.dependencies, 'dependencies'),
      propSchema,
      props: {
        mode: manifest.propsMode,
        fieldNames,
        requiredFields,
        optionalFields,
        fields: cloneJson(fields, 'prop fields')
      },
      fixture: {
        fixturePath: WS20_BUNDLED_FIXTURE_PATHS.ws17Fixtures,
        contract: cloneJson(manifest.fixtureContract, 'fixture contract'),
        caseCount: cases.length,
        cases
      },
      renderer: cloneJson(manifest.renderer, 'renderer'),
      style: cloneJson(manifest.style, 'style'),
      descriptorDigest: manifest.descriptorDigest
    };
  });
}

function buildFamilies(variants) {
  return ws17.WS17_FAMILY_IDS.map(family => ({
    family,
    count: variants.filter(variant => variant.family === family).length,
    variants: variants.filter(variant => variant.family === family).map(variant => variant.id)
  }));
}

function buildIndustryPresets() {
  return ws18.WS18_INDUSTRY_PRESETS.map(preset => ({
    id: preset.id,
    label: preset.label,
    description: preset.description,
    visualDirection: preset.visualDirection,
    appearance: cloneJson(preset.appearance, 'preset appearance'),
    branding: cloneJson(preset.branding, 'preset branding'),
    fixture: preset.fixture,
    fixturePath: 'packages/site-spec/src/ws18-industry/' + preset.fixture,
    origin: preset.origin,
    layout: preset.layout,
    shell: [...preset.shell],
    primaryCtaModule: preset.primaryCtaModule,
    demoEmail: preset.demoEmail
  }));
}

function buildPageComposition() {
  const catalog = ws19.buildWs19Catalog();
  return {
    spec: cloneJson(catalog.spec, 'page composition spec'),
    pageTypes: [...catalog.pageTypes],
    basePageTypes: [...catalog.basePageTypes],
    detailPageTypes: [...catalog.detailPageTypes],
    navPageTypes: [...catalog.navPageTypes],
    pageLabels: cloneJson(catalog.pageLabels, 'page labels'),
    routePatterns: cloneJson(catalog.routePatterns, 'route patterns'),
    detailRouteCollections: cloneJson(catalog.detailRouteCollections, 'detail route collections'),
    shellSlots: cloneJson(catalog.shellSlots, 'shell slots'),
    builtinSectionModules: [...catalog.builtinSectionModules],
    limits: cloneJson(catalog.limits, 'composition limits'),
    reusableModuleCount: catalog.reusableModuleCount,
    reusableModules: catalog.reusableModules.map(entry => ({
      id: entry.id,
      family: entry.family,
      variant: entry.variant,
      kind: entry.kind,
      shellSlot: entry.shellSlot,
      version: entry.version,
      usableAsSection: entry.usableAsSection,
      usableAsShell: entry.usableAsShell
    }))
  };
}

function buildAiGuide() {
  return {
    schema: WS20_AI_GUIDE_SCHEMA,
    version: WS20_AI_GUIDE_VERSION,
    purpose:
      'Machine-readable local catalog for AI authoring tools: list the 35 module variants, typed prop schemas, preset fixture props, device widths, brand controls, industry presets, page composition and generated preview config without executing arbitrary content.',
    entryPoints: {
      registryJson: 'packages/site-spec/src/ws20-local/fixtures/registry.ws20.json',
      catalogCommand: 'node packages/site-spec/src/ws20-local/cli.mjs catalog',
      registryCommand: 'node packages/site-spec/src/ws20-local/cli.mjs registry',
      configCommand: 'node packages/site-spec/src/ws20-local/cli.mjs config',
      validateCommand: 'node packages/site-spec/src/ws20-local/cli.mjs validate --input <spec.json> [--scope <scope>]',
      previewCommand: 'node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir> [--serve]',
      moduleApi: 'packages/site-spec/src/ws20-local/index.mjs',
      authoringDocs: 'packages/site-spec/src/ws20-local/AUTHORING.md'
    },
    whereToEdit: {
      industrySpecs: [
        'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
        'packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json',
        'packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json',
        'packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json'
      ],
      multiPageSpecs: [
        'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json',
        'packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json'
      ],
      moduleFixtures: WS20_BUNDLED_FIXTURE_PATHS.ws17Fixtures,
      brandTokenSource: 'packages/site-spec/design-system/tokens.mjs'
    },
    workflow: [
      'Read variants[].propSchema and variants[].fixture.cases[].props before editing a module.',
      'Choose a WS18 version:2 industry spec or WS19 multi-page-site version:1 spec; only closed fields are allowed.',
      'Edit copy, module selection, ordering, preset, colorMode, density or branding in the closed spec.',
      'Run cli.mjs validate; fix structured errors before composing.',
      'Run cli.mjs preview --out <new-dir> (optionally --serve) for exact local files and the generated preview config.',
      'Review snapshot evidence; do not treat local snapshots as owner, visual, accessibility or performance acceptance.'
    ],
    constraints: [
      'No arbitrary HTML, JavaScript, CSS, URLs, forms, remote assets or executable values in specs or preview files.',
      'No scripts, inline event handlers, iframes, embeds, forms or external hrefs in composed preview files.',
      'No network calls, provider calls, paid services, live services, credentials or secrets.',
      'Only the frozen 63-token WS4 vocabulary; branding overrides must pass all 12 WCAG 2.2 AA contrast pairs.',
      'Loopback-only read-only preview server with GET/HEAD, explicit route map and no-store/no-script headers.',
      'Deterministic digests pin catalog, config, previews and snapshots; stale or substituted evidence is refused.'
    ],
    variantSelection: {
      variantCount: 35,
      familyCount: 18,
      familyIds: [...ws17.WS17_FAMILY_IDS],
      shellVariants: ws17.WS17_VARIANT_IDS.filter(id => ws17.getWs17Descriptor(id)?.kind === 'shell'),
      contentVariants: ws17.WS17_VARIANT_IDS.filter(id => ws17.getWs17Descriptor(id)?.kind === 'content'),
      fixturePresets: [...WS20_MODULE_PREVIEW_POLICY.presetIds],
      isolatedPreviewPathTemplate: WS20_MODULE_PREVIEW_POLICY.pathTemplate
    },
    outputFiles: {
      catalogIndex: 'index.html',
      generatedConfig: 'preview-config.json',
      machineRegistry: 'registry.json',
      sitesRoot: 'sites/<site-id>/',
      modulePreviewsRoot: 'modules/<variant-id>/<preset>/'
    },
    snapshotNotice: WS20_SNAPSHOT_NOTICE
  };
}

function buildCatalogRevision(generatedConfig, fixtureCheck) {
  return {
    ...cloneJson(generatedConfig.catalogRevision, 'catalog revision'),
    fixtureCaseCount: fixtureCheck.caseCount,
    expectedFixtureCaseCount: fixtureCheck.expectedCaseCount,
    modulePreviewCount: 35,
    modulePreviewCaseCount: 70
  };
}

export function buildWs20Catalog(options) {
  const opts = checkOptions(options, 'buildWs20Catalog', ['fixtureSet', 'previewConfig']);
  const fixtureSet = opts.fixtureSet === undefined ? WS20_BUNDLED_FIXTURE_DATA.ws17Fixtures : opts.fixtureSet;
  const fixtureCheck = ws17.validateWs17ModuleFixtures(fixtureSet);
  if (!fixtureCheck.ok) {
    throw new Ws20LocalError('invalid_module_fixtures', 'WS17 module fixtures failed validation', fixtureCheck.errors);
  }
  const generatedConfig = opts.previewConfig === undefined ? buildWs20PreviewConfig() : opts.previewConfig;
  const configCheck = validateWs20PreviewConfig(generatedConfig, {
    expectedDigest: generatedConfig?.configDigest
  });
  if (!configCheck.ok) {
    throw new Ws20LocalError('invalid_preview_config', 'Generated preview config failed validation', configCheck.errors);
  }
  const variants = buildVariants(fixtureSet, fixtureCheck);
  const families = buildFamilies(variants);
  const brandControls = buildWs20BrandControls();
  const body = {
    schema: WS20_CATALOG_SCHEMA,
    version: WS20_CATALOG_VERSION,
    notice: WS20_CATALOG_NOTICE,
    contract: cloneJson({
      schema: WS20_CONTRACT.schema,
      version: WS20_CONTRACT.version,
      status: WS20_CONTRACT.status,
      requirement: WS20_CONTRACT.requirement,
      provides: WS20_CONTRACT.provides,
      boundaries: WS20_CONTRACT.boundaries
    }, 'contract'),
    ai: buildAiGuide(),
    catalogRevision: buildCatalogRevision(generatedConfig, fixtureCheck),
    deviceWidths: cloneJson(WS20_DEVICE_WIDTHS, 'device widths'),
    breakpoints: cloneJson(WS20_BREAKPOINTS, 'breakpoints'),
    brandControls,
    variantCount: variants.length,
    variantIds: ws17.WS17_VARIANT_IDS,
    familyCount: families.length,
    families,
    variants,
    fixtures: {
      schema: ws17.WS17_FIXTURE_SCHEMA,
      version: ws17.WS17_FIXTURE_VERSION,
      fixturePath: WS20_BUNDLED_FIXTURE_PATHS.ws17Fixtures,
      caseCount: fixtureCheck.caseCount,
      expectedCaseCount: fixtureCheck.expectedCaseCount,
      countsByPreset: cloneJson(fixtureCheck.countsByPreset, 'fixture preset counts'),
      presets: [...WS20_MODULE_PREVIEW_POLICY.presetIds],
      appearances: [
        { preset: 'fieldnote', colorMode: 'light', density: 'comfortable' },
        { preset: 'signal', colorMode: 'dark', density: 'compact' }
      ]
    },
    industryPresets: buildIndustryPresets(),
    pageComposition: buildPageComposition(),
    preview: {
      modulePreviews: cloneJson(generatedConfig.modulePreviews, 'module previews'),
      securityPolicy: cloneJson(WS20_SECURITY_POLICY, 'security policy'),
      siteIds: [...generatedConfig.summary.siteIds],
      siteCount: generatedConfig.summary.siteCount,
      pageCount: generatedConfig.summary.pageCount,
      routeCount: generatedConfig.summary.routeCount,
      generatedConfigDigest: generatedConfig.configDigest
    },
    generatedConfig,
    catalogDigest: ''
  };
  const { catalogDigest: ignored, ...withoutDigest } = body;
  const catalogDigest = digestCanonical(withoutDigest);
  const catalog = { ...body, catalogDigest };
  const checked = freezeDeep(catalog);
  return checked;
}

export function buildWs20Registry(options) {
  const opts = checkOptions(options, 'buildWs20Registry', ['fixtureSet', 'previewConfig', 'catalog']);
  const catalog = opts.catalog === undefined
    ? buildWs20Catalog({
      ...(opts.fixtureSet !== undefined ? { fixtureSet: opts.fixtureSet } : {}),
      ...(opts.previewConfig !== undefined ? { previewConfig: opts.previewConfig } : {})
    })
    : opts.catalog;
  const body = {
    schema: WS20_REGISTRY_SCHEMA,
    version: WS20_REGISTRY_VERSION,
    notice: WS20_CATALOG_NOTICE,
    ai: cloneJson(catalog.ai, 'ai guide'),
    catalog,
    catalogDigest: catalog.catalogDigest
  };
  const registryDigest = digestCanonical(body);
  return freezeDeep({ ...body, registryDigest });
}
