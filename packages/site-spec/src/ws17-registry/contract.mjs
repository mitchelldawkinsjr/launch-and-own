// WS17 registry reconciliation contract (M3 hub #313, work thread #361).
//
// Owns the reconciled 35-variant / 18-family catalog registry built from the
// live WS7/WS8 foundation descriptors and the WS12-WS16 M3 slice descriptors.
// Pure data only: no Node built-ins, DOM globals, network, callbacks or shared
// file edits.

export const WS17_SCHEMA = 'launch-and-own/ws17-registry';
export const WS17_VERSION = 1;
export const WS17_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws17-module-variants';
export const WS17_MODULE_VARIANTS_VERSION = 1;
export const WS17_FIXTURE_SCHEMA = 'launch-and-own/ws17-module-fixtures';
export const WS17_FIXTURE_VERSION = 1;
export const WS17_CATALOG_SCHEMA = 'launch-and-own/ws17-catalog';
export const WS17_CATALOG_VERSION = 1;
export const WS17_REPORT_SCHEMA = 'launch-and-own/ws17-reconciliation-report';
export const WS17_REPORT_VERSION = 1;
export const WS17_RENDER_RESULT_SCHEMA = 'launch-and-own/ws17-render-result';
export const WS17_RENDER_RESULT_VERSION = 1;
export const WS17_CLI_SCHEMA = 'launch-and-own/ws17-cli';
export const WS17_CLI_VERSION = 1;
export const WS17_DEMO_SCHEMA = 'launch-and-own/ws17-demo';
export const WS17_DEMO_VERSION = 1;
export const WS17_ERROR_SCHEMA = 'launch-and-own/ws17-error';
export const WS17_ERROR_VERSION = 1;
export const WS17_EXPORT_NOTICE =
  'This WS17 registry reconciliation evidence is offline only; it is not owner acceptance, deployment or live-service acceptance.';

export const WS17_REGISTRY_ID = 'launch-and-own/ws17-reconciled-registry';

export const WS17_FOUNDATION_VARIANT_COUNT = 10;
export const WS17_NEW_VARIANT_COUNT = 25;
export const WS17_TOTAL_VARIANT_COUNT = 35;
export const WS17_TOTAL_FAMILY_COUNT = 18;
export const WS17_TOKEN_COUNT = 63;

export const WS17_PRESET_APPEARANCES = Object.freeze([
  Object.freeze({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' }),
  Object.freeze({ preset: 'signal', colorMode: 'dark', density: 'compact' })
]);

export const WS17_ISOLATION = Object.freeze({
  scopeKey: 'site:ws17-isolated',
  rootSlot: 'root',
  contentSlot: 'index:01',
  headerSlot: 'header',
  footerSlot: 'footer',
  normalized: Object.freeze({
    name: 'Fixture Studio',
    tagline: 'A calm fixture tagline for isolated rendering',
    about: 'A fictional fixture studio used only to validate isolated registry rendering.',
    services: Object.freeze(['Fixture service one', 'Fixture service two']),
    contactEmail: 'hello@fixture-studio.example'
  }),
  contactEmail: 'hello@fixture-studio.example'
});

export const WS17_SLICE_DEFINITIONS = Object.freeze([
  Object.freeze({
    key: 'ws7',
    streamId: 'M2',
    library: 'ws7-implement',
    sourceDir: 'packages/site-spec/src/ws7-implement',
    expectedCount: 5,
    foundation: true
  }),
  Object.freeze({
    key: 'ws8',
    streamId: 'M2',
    library: 'ws8-implement',
    sourceDir: 'packages/site-spec/src/ws8-implement',
    expectedCount: 5,
    foundation: true
  }),
  Object.freeze({
    key: 'ws12',
    streamId: 'WS12',
    library: 'ws12-shell',
    sourceDir: 'packages/site-spec/src/ws12-shell',
    expectedCount: 5,
    foundation: false
  }),
  Object.freeze({
    key: 'ws13',
    streamId: 'WS13',
    library: 'ws13-service',
    sourceDir: 'packages/site-spec/src/ws13-service',
    expectedCount: 5,
    foundation: false
  }),
  Object.freeze({
    key: 'ws14',
    streamId: 'WS14',
    library: 'ws14-trust',
    sourceDir: 'packages/site-spec/src/ws14-trust',
    expectedCount: 6,
    foundation: false
  }),
  Object.freeze({
    key: 'ws15',
    streamId: 'WS15',
    library: 'ws15-conversion',
    sourceDir: 'packages/site-spec/src/ws15-conversion',
    expectedCount: 4,
    foundation: false
  }),
  Object.freeze({
    key: 'ws16',
    streamId: 'WS16',
    library: 'ws16-people',
    sourceDir: 'packages/site-spec/src/ws16-people',
    expectedCount: 5,
    foundation: false
  })
]);

export const WS17_CONTRACT = Object.freeze({
  schema: WS17_SCHEMA,
  version: WS17_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Reconcile the 25 new WS12-WS16 variants with the 10 accepted M2 foundation variants into one 35-variant / 18-family reviewed registry and catalog, validating schema fixtures, dependencies, versioning, IDs, token contrast, duplication and per-module isolated rendering without editing the frozen 14-variant default registry.',
  variantCount: WS17_TOTAL_VARIANT_COUNT,
  foundationCount: WS17_FOUNDATION_VARIANT_COUNT,
  newVariantCount: WS17_NEW_VARIANT_COUNT,
  familyCount: WS17_TOTAL_FAMILY_COUNT,
  defaultRegistryCount: 14,
  mode:
    'Reconciled registry created with WS5 createModuleRegistry over live slice descriptors and renderer functions; no copied templates, no duplicate implementation and no shared-file edits.',
  validation: Object.freeze({
    schemaFixtures:
      'Every fixture case is validated against its registered WS5 descriptor prop schema and the owning slice validator; both fieldnote and signal appearances are required for every variant.',
    dependencies:
      'Descriptor requires/bindings/content dependencies, WS6 dependency planning and every declared slice dependency contract are verified with no runtime or network dependency.',
    versioning:
      'Every descriptor stays module/contract/schema version 1 with typed schema v1, compatible WS5 versions and matching fixture/catalog/report versions.',
    ids:
      'All 35 ids are unique <family>.<variant> identifiers across 18 families, match the WS11 accepted catalog, and derive deterministic lo-<12 hex> instance IDs.',
    tokenContrast:
      'All presets and light/dark color modes satisfy every WCAG 2.2 AA pair in the frozen WS2/WS4 contrast contract with exactly 63 semantic tokens.',
    duplication:
      'Duplicate ids, shared renderer function references, copied structural templates and duplicate layouts are refused; each variant owns its slice renderer entry and scoped style contribution.',
    isolatedRendering:
      'Each variant fixture renders alone in a scoped document that passes WS3 validateRenderedHtml and WS2 validateScopedCss with deterministic IDs, no remote assets, no scripts and no scopeKey leak.'
  }),
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws17-registry/**',
      'packages/site-spec/test/ws17-registry/**'
    ]),
    ws11AssignedPath: 'packages/site-spec/src/ws17-reconcile/**',
    implementedPath: 'packages/site-spec/src/ws17-registry/**',
    scopePathNote:
      'The task scope globs for this workstream are packages/site-spec/{src,test}/ws17-registry/**; the wiring stream owns any alias to the WS11 plan path ws17-reconcile.',
    runtimeChanges: Object.freeze([]),
    providerCalls: Object.freeze([]),
    networkRequired: false,
    defaultRegistryMutated: false
  }),
  notice: WS17_EXPORT_NOTICE
});

export const WS17_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws17-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1',
    'ws11-confirm@1',
    'ws12-shell@1',
    'ws13-service@1',
    'ws14-trust@1',
    'ws15-conversion@1',
    'ws16-people@1'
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

// Exact minimal proposals for the wiring stream. WS17 does not edit shared files.
export const WS17_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS17 reconciliation slice from the package source entry point after the existing WS10 export.',
    before: "export * from './ws10-independent/index.mjs';\n",
    after:
      "export * from './ws10-independent/index.mjs';\nexport * from './ws17-registry/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS17 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws10": "./src/ws10-independent/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws5": "node ./src/ws5-implement/demo.mjs",',
      '    "ws6": "node ./src/ws6-implement/cli.mjs",',
      '    "ws7": "node ./src/ws7-implement/cli.mjs",',
      '    "ws8": "node ./src/ws8-implement/cli.mjs",',
      '    "ws9": "node ./src/ws9-compose/cli.mjs",',
      '    "ws10": "node ./src/ws10-independent/cli.mjs"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws10": "./src/ws10-independent/index.mjs",',
      '    "./ws17": "./src/ws17-registry/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws5": "node ./src/ws5-implement/demo.mjs",',
      '    "ws6": "node ./src/ws6-implement/cli.mjs",',
      '    "ws7": "node ./src/ws7-implement/cli.mjs",',
      '    "ws8": "node ./src/ws8-implement/cli.mjs",',
      '    "ws9": "node ./src/ws9-compose/cli.mjs",',
      '    "ws10": "node ./src/ws10-independent/cli.mjs",',
      '    "ws17": "node ./src/ws17-registry/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs npm test (node --test) in packages/site-spec, so test/ws17-registry/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS17_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws17-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws17-registry/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The site-spec CI job runs the package test suite; WS17 tests under test/ws17-registry are discovered without workflow, package-dependency or root-script changes.'
});
