// WS20 local module catalog and website preview contract (M4 hub #313).
//
// Deterministic, pure data: schema/version constants, device widths, brand
// control policy, preview security policy, bundled preview sources and the
// exact minimal wiring proposals for shared files. No Node built-ins, DOM
// globals, network calls or paid/live services.

export const WS20_SCHEMA = 'launch-and-own/ws20-local';
export const WS20_VERSION = 1;
export const WS20_CATALOG_SCHEMA = 'launch-and-own/ws20-local-catalog';
export const WS20_CATALOG_VERSION = 1;
export const WS20_REGISTRY_SCHEMA = 'launch-and-own/ws20-local-registry';
export const WS20_REGISTRY_VERSION = 1;
export const WS20_VALIDATION_SCHEMA = 'launch-and-own/ws20-validation';
export const WS20_VALIDATION_VERSION = 1;
export const WS20_PREVIEW_CONFIG_SCHEMA = 'launch-and-own/ws20-preview-config';
export const WS20_PREVIEW_CONFIG_VERSION = 1;
export const WS20_PREVIEW_SCHEMA = 'launch-and-own/ws20-local-preview';
export const WS20_PREVIEW_VERSION = 1;
export const WS20_SITE_PREVIEW_SCHEMA = 'launch-and-own/ws20-site-preview';
export const WS20_SITE_PREVIEW_VERSION = 1;
export const WS20_MODULE_PREVIEW_SCHEMA = 'launch-and-own/ws20-module-preview';
export const WS20_MODULE_PREVIEW_VERSION = 1;
export const WS20_POLICY_SCHEMA = 'launch-and-own/ws20-preview-policy';
export const WS20_POLICY_VERSION = 1;
export const WS20_BRAND_CONTROLS_SCHEMA = 'launch-and-own/ws20-brand-controls';
export const WS20_BRAND_CONTROLS_VERSION = 1;
export const WS20_AI_GUIDE_SCHEMA = 'launch-and-own/ws20-ai-guide';
export const WS20_AI_GUIDE_VERSION = 1;
export const WS20_CLI_SCHEMA = 'launch-and-own/ws20-cli';
export const WS20_CLI_VERSION = 1;
export const WS20_DEMO_SCHEMA = 'launch-and-own/ws20-local-demo';
export const WS20_DEMO_VERSION = 1;
export const WS20_ERROR_SCHEMA = 'launch-and-own/ws20-error';
export const WS20_ERROR_VERSION = 1;

export const WS20_EXPORT_NOTICE =
  'WS20 local catalog and website preview output is an offline, local-only preview of fictional demo content. It is not an approval, deployment or live customer website.';
export const WS20_PREVIEW_NOTICE =
  'This local website preview serves exact offline composed files from loopback only. No scripts, remote assets, paid services or live provider calls are used.';
export const WS20_CATALOG_NOTICE =
  'WS20 machine-readable local module catalog for authors and AI tools; offline data only, with no executable content and no paid or live services.';
export const WS20_SNAPSHOT_NOTICE =
  'WS20 snapshots pin deterministic catalog, generated config, module preview and preview file evidence for offline review; they are not owner or visual acceptance.';

export const WS20_DEVICE_WIDTHS = Object.freeze([
  Object.freeze({ id: 'mobile', label: 'Mobile', width: 375, height: 900 }),
  Object.freeze({ id: 'tablet', label: 'Tablet', width: 768, height: 1024 }),
  Object.freeze({ id: 'desktop', label: 'Desktop', width: 1440, height: 1000 })
]);

export const WS20_BREAKPOINTS = Object.freeze({
  narrowMaxPx: 640,
  mediumMinPx: 720,
  wideMinPx: 1024
});

export const WS20_LIMITS = Object.freeze({
  maxInputBytes: 128000,
  maxPreviewFileBytes: 524288,
  maxPreviewFiles: 256,
  maxSitesPerPreview: 24,
  maxLabelChars: 120,
  maxPathLength: 260
});

export const WS20_SECURITY_POLICY = Object.freeze({
  schema: WS20_POLICY_SCHEMA,
  version: WS20_POLICY_VERSION,
  noArbitraryExecutableContent: true,
  noScripts: true,
  noInlineEventHandlers: true,
  noIframesOrEmbeds: true,
  noForms: true,
  noRemoteAssets: true,
  noNetworkRequests: true,
  noProviderCalls: true,
  noPaidServices: true,
  noLiveServices: true,
  noCredentialsOrSecrets: true,
  noScopeKeyLeak: true,
  bindsLoopbackOnly: true,
  readOnlyServer: true,
  allowedMethods: Object.freeze(['GET', 'HEAD']),
  allowedFileExtensions: Object.freeze(['.css', '.html', '.xml', '.txt', '.json']),
  allowedContentTypes: Object.freeze([
    'text/css; charset=utf-8',
    'text/html; charset=utf-8',
    'application/xml; charset=utf-8',
    'text/plain; charset=utf-8',
    'application/json; charset=utf-8'
  ]),
  csp:
    "default-src 'none'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  inputPolicy:
    'Only closed, typed WS18 version:2 industry specs and WS19 multi-page-site version:1 specs are accepted. Arbitrary HTML, JavaScript, CSS, URLs, executable values, remote assets, forms and third-party service payloads are refused before composition.',
  serverPolicy:
    'The local preview server binds 127.0.0.1 only, accepts GET and HEAD only, serves exact precomposed files from an explicit route map, sends no-store/nosniff/referrer/no-script CSP headers and performs no network or provider calls.'
});

export const WS20_BUNDLED_SITE_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'industry-nonprofit',
    kind: 'industry',
    source: 'ws18-industry',
    label: 'Nonprofit - Lantern Square Community Trust',
    fixturePath: 'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
    fixtureKey: 'nonprofit',
    scopeKey: 'site:ws20-industry-nonprofit',
    origin: 'https://lantern-square.example'
  }),
  Object.freeze({
    id: 'industry-home-services',
    kind: 'industry',
    source: 'ws18-industry',
    label: 'Home services - Copper Latch Home Services',
    fixturePath: 'packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json',
    fixtureKey: 'home-services',
    scopeKey: 'site:ws20-industry-home-services',
    origin: 'https://copper-latch.example'
  }),
  Object.freeze({
    id: 'industry-wellness-creator',
    kind: 'industry',
    source: 'ws18-industry',
    label: 'Wellness / creator - Stillwater Studio & Circle',
    fixturePath: 'packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json',
    fixtureKey: 'wellness-creator',
    scopeKey: 'site:ws20-industry-wellness-creator',
    origin: 'https://stillwater-studio.example'
  }),
  Object.freeze({
    id: 'industry-professional-services',
    kind: 'industry',
    source: 'ws18-industry',
    label: 'Professional services - Northline Advisory Collective',
    fixturePath: 'packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json',
    fixtureKey: 'professional-services',
    scopeKey: 'site:ws20-industry-professional-services',
    origin: 'https://northline-advisory.example'
  }),
  Object.freeze({
    id: 'site-multi-page-fieldnote',
    kind: 'site',
    source: 'ws19-multi',
    label: 'Multi-page - Cedar & Lane Studio',
    fixturePath: 'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json',
    fixtureKey: 'multi-page-fieldnote',
    scopeKey: 'site:ws20-multi-page',
    origin: 'https://cedar-lane.example'
  }),
  Object.freeze({
    id: 'site-single-page-signal',
    kind: 'site',
    source: 'ws19-multi',
    label: 'Single-page - Northline Works',
    fixturePath: 'packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json',
    fixtureKey: 'single-page-signal',
    scopeKey: 'site:ws20-single-page',
    origin: 'https://northline-works.example'
  })
]);

export const WS20_BUNDLED_SITE_IDS = Object.freeze(
  WS20_BUNDLED_SITE_DEFINITIONS.map(definition => definition.id)
);

export const WS20_MODULE_PREVIEW_POLICY = Object.freeze({
  schema: WS20_MODULE_PREVIEW_SCHEMA,
  version: WS20_MODULE_PREVIEW_VERSION,
  variantCount: 35,
  familyCount: 18,
  presetIds: Object.freeze(['fieldnote', 'signal']),
  requiredCaseCount: 70,
  pathTemplate: 'modules/<variant-id>/<preset>/index.html',
  usesLiveCatalog: 'launch-and-own/ws17-reconciled-registry',
  isolatedRender: 'WS17 renderIsolatedModule with bundled fixture cases; no copied templates or renderers.'
});

export const WS20_CONTRACT = Object.freeze({
  schema: WS20_SCHEMA,
  version: WS20_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Local module catalog and website preview: list variant IDs, version/schema/props, fixture, device widths, brand controls and generated config; no arbitrary executable content, no paid or live services; snapshot tests, authoring docs and machine-readable registry for AI.',
  provides: Object.freeze({
    moduleCatalog: true,
    machineReadableRegistry: true,
    generatedPreviewConfig: true,
    localWebsitePreview: true,
    isolatedModulePreviews: true,
    brandControls: true,
    deviceWidths: true,
    snapshotTests: true,
    authoringDocs: true
  }),
  bundledSiteIds: WS20_BUNDLED_SITE_IDS,
  bundledSiteCount: WS20_BUNDLED_SITE_DEFINITIONS.length,
  deviceWidths: WS20_DEVICE_WIDTHS,
  breakpoints: WS20_BREAKPOINTS,
  securityPolicy: WS20_SECURITY_POLICY,
  boundaries: Object.freeze({
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws20-local/**',
      'packages/site-spec/test/ws20-local/**'
    ]),
    sharedFilesEdited: false,
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false,
    providerCalls: Object.freeze([]),
    networkRequired: false,
    paidServices: Object.freeze([]),
    liveServices: Object.freeze([]),
    arbitraryExecutableContent: false,
    secondPublishingStack: false,
    reuse:
      'Reuses WS17 reconciled descriptors/renderers/fixtures and live isolated renderer, WS18 industry presets/composition/validation, WS19 multi-page composition/routes/SEO/preview, WS4 design tokens/branding/contrast and WS2/WS3 safety/digest/HTML/CSS validators without copying templates or mutating shared registries.'
  }),
  notice: WS20_EXPORT_NOTICE
});

export const WS20_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws20-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1',
    'ws9-compose@1',
    'ws10-independent@1',
    'ws11-confirm@1',
    'ws12-shell@1',
    'ws13-service@1',
    'ws14-trust@1',
    'ws15-conversion@1',
    'ws16-people@1',
    'ws17-registry@1',
    'ws18-industry@1',
    'ws19-multi@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./cli.mjs', './demo.mjs']),
  networkRequiredForRendering: false,
  assetPipeline: 'disabled-pending-asset-contract',
  defaultRegistryMutated: false,
  secondPublishingStack: false,
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)'
});

// Exact minimal proposals for the wiring stream. WS20 does not edit shared files.
export const WS20_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS20 local catalog and preview slice from the package source entry point after the existing WS17 export.',
    before: "export * from './ws17-registry/index.mjs';\n",
    after:
      "export * from './ws17-registry/index.mjs';\nexport * from './ws20-local/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS20 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws17": "./src/ws17-registry/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws17": "node ./src/ws17-registry/cli.mjs"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws17": "./src/ws17-registry/index.mjs",',
      '    "./ws20": "./src/ws20-local/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws17": "node ./src/ws17-registry/cli.mjs",',
      '    "ws20": "node ./src/ws20-local/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws20-local/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS20_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws20-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws20-local/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  demoCommand: 'node packages/site-spec/src/ws20-local/demo.mjs',
  cliCommand: 'node packages/site-spec/src/ws20-local/cli.mjs catalog',
  previewCommand: 'node packages/site-spec/src/ws20-local/cli.mjs preview --out <new-dir>'
});
