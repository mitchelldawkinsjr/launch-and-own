// WS7 original shell/content variant contract (M2 hub #313, work thread #333).
//
// Owns exactly five original variants: navigation.classic, footer.simple,
// hero.split, about.split-story and services.icon-grid. Pure data only: no Node
// built-ins, DOM globals, network, provider calls or shared-file edits.

export const WS7_SCHEMA = 'launch-and-own/ws7-implement';
export const WS7_VERSION = 1;
export const WS7_VALIDATION_SCHEMA = 'launch-and-own/ws7-composition-validation';
export const WS7_VALIDATION_VERSION = 1;
export const WS7_BUNDLE_SCHEMA = 'launch-and-own/ws7-variant-composition';
export const WS7_BUNDLE_VERSION = 1;
export const WS7_RENDER_RESULT_SCHEMA = 'launch-and-own/ws7-variant-render-result';
export const WS7_RENDER_RESULT_VERSION = 1;
export const WS7_CATALOG_SCHEMA = 'launch-and-own/ws7-catalog';
export const WS7_CATALOG_VERSION = 1;
export const WS7_FIXTURE_SCHEMA = 'launch-and-own/ws7-module-fixtures';
export const WS7_FIXTURE_VERSION = 1;

export const WS7_VARIANT_IDS = Object.freeze([
  'navigation.classic',
  'footer.simple',
  'hero.split',
  'about.split-story',
  'services.icon-grid'
]);

export const WS7_VARIANT_SET = new Set(WS7_VARIANT_IDS);

export const WS7_VARIANTS = Object.freeze({
  'navigation.classic': Object.freeze({
    id: 'navigation.classic',
    family: 'navigation',
    variant: 'classic',
    kind: 'shell',
    shellSlot: 'header',
    label: 'Classic navigation',
    description: 'Brand-led classic header with inline route/section navigation and a visible current-page state.',
    classes: Object.freeze(['lo-header', 'lo-header-bar']),
    bindings: Object.freeze(['name'])
  }),
  'footer.simple': Object.freeze({
    id: 'footer.simple',
    family: 'footer',
    variant: 'simple',
    kind: 'shell',
    shellSlot: 'footer',
    label: 'Simple footer',
    description: 'Quiet single-line footer with brand and validated route or section actions.',
    classes: Object.freeze(['lo-footer', 'lo-footer-minimal']),
    bindings: Object.freeze(['name'])
  }),
  'hero.split': Object.freeze({
    id: 'hero.split',
    family: 'hero',
    variant: 'split',
    kind: 'content',
    shellSlot: null,
    label: 'Split hero',
    description: 'Two-column hero statement paired with a local responsive visual panel.',
    classes: Object.freeze(['lo-hero', 'lo-hero-split', 'lo-section']),
    bindings: Object.freeze(['name', 'tagline', 'about'])
  }),
  'about.split-story': Object.freeze({
    id: 'about.split-story',
    family: 'about',
    variant: 'split-story',
    kind: 'content',
    shellSlot: null,
    label: 'Split story about',
    description: 'Split narrative about section with prose and a local responsive story panel.',
    classes: Object.freeze(['lo-about', 'lo-about-split', 'lo-section']),
    bindings: Object.freeze(['name', 'about'])
  }),
  'services.icon-grid': Object.freeze({
    id: 'services.icon-grid',
    family: 'services',
    variant: 'icon-grid',
    kind: 'content',
    shellSlot: null,
    label: 'Icon grid services',
    description: 'Responsive service card grid with numbered icon badges and no remote assets.',
    classes: Object.freeze(['lo-services', 'lo-services-grid', 'lo-section']),
    bindings: Object.freeze(['services'])
  })
});

export const WS7_BEHAVIOR_CONTRACT = Object.freeze({
  schema: 'launch-and-own/ws7-behavior',
  version: 1,
  keyboard: Object.freeze({
    skipLink: '#main',
    navigationLandmark: 'nav[aria-label="Main navigation"]',
    currentPageAttribute: 'aria-current="page"',
    focusRingToken: 'focus.ring',
    focusRingVar: 'var(--lo-focus-ring)',
    focusVisibleSelector: ':focus-visible',
    focusOutline: '3px solid var(--lo-focus-ring)',
    touchTargetToken: 'density.touchTarget',
    touchTargetMinimumPx: 44,
    rules: Object.freeze([
      'Every page starts with a skip link to #main before the header landmark.',
      'Navigation is plain anchors only; no script, keyboard trap, hover-only control or fake button.',
      'The current page/section link carries aria-current="page" when it targets the current page.',
      'Focus-visible rings use focus.ring on standard surfaces and text.inverse on inverse footer surfaces.'
    ])
  }),
  mobile: Object.freeze({
    base: 'single-column mobile-first layout',
    narrowMaxPx: 640,
    mediumMinPx: 720,
    wideMinPx: 1024,
    rules: Object.freeze([
      'Classic navigation and simple footer stack vertically at <=640px and keep >=44px touch targets.',
      'Split hero and split-story collapse to one column on narrow viewports and widen to two columns >=720px.',
      'Icon grid is one column on narrow viewports, two columns >=720px and three columns >=1024px.',
      'Containers use min-width: 0, max-width and wrapping so no horizontal overflow occurs.',
      'Reduced motion forces 0ms/linear durations and removes transforms via prefers-reduced-motion.'
    ])
  }),
  reducedMotion: Object.freeze({
    mediaQuery: '(prefers-reduced-motion: reduce)',
    durationVar: 'var(--lo-motion-reduced-duration)',
    easeVar: 'var(--lo-motion-reduced-ease)'
  })
});

export const WS7_CONTRACT = Object.freeze({
  schema: WS7_SCHEMA,
  version: WS7_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Implement original shell and content variants navigation.classic, footer.simple, hero.split, about.split-story and services.icon-grid with validated fixtures and keyboard/mobile behavior, scoped to these variants.',
  variants: WS7_VARIANT_IDS,
  variantCount: WS7_VARIANT_IDS.length,
  mode: 'launch-and-own/ws7-variant-registry over frozen WS2/WS3 tokens, WS4 primitives, WS5 validator and WS6 metadata/dependencies',
  behavior: WS7_BEHAVIOR_CONTRACT,
  validation: Object.freeze({
    registry:
      'Only the five WS7 variants are registered in WS7_MODULE_REGISTRY; modules outside this set are refused.',
    props:
      'Typed closed props reuse WS5 schema validation, WS3 safe-text rules and WS2 legacy defaults; unknown props and markup are refused.',
    pages:
      'Every composed page passes frozen WS3 validateRenderedHtml and WS2 validateScopedCss with resolved token vars, deterministic WS5 instance IDs and WS5 internal-link validation.',
    exportEvidence:
      'Export manifests carry WS2 spec digest and provenance without customer copy or scopeKey and are refused when stale or substituted.'
  }),
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws7-implement/**',
      'packages/site-spec/test/ws7-implement/**'
    ]),
    runtimeChanges: Object.freeze([]),
    providerCalls: Object.freeze([]),
    networkRequired: false
  }),
  notice: 'WS7 variant composition is offline static output only; it is not an approval or a deployed website.'
});

export const WS7_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws7-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapter: './cli.mjs',
  nodeOnlyDemo: './demo.mjs',
  networkRequiredForRendering: false,
  assetPipeline: 'disabled-pending-asset-contract',
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)',
  publicationBoundary: 'Offline static composition only; no route, Worker, binding, migration, provider write or second publishing path.'
});

// Exact minimal proposals for the wiring stream. WS7 does not edit shared files.
export const WS7_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS7 pure variant slice from the package source entry point.',
    before: "export * from './router.mjs';\n",
    after: "export * from './router.mjs';\nexport * from './ws7-implement/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS7 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '  "exports": {',
      '    ".": "./index.mjs",',
      '    "./config": "./config.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test"',
      '  }'
    ].join('\n'),
    after: [
      '  "exports": {',
      '    ".": "./index.mjs",',
      '    "./config": "./config.mjs",',
      '    "./ws7": "./src/ws7-implement/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws7": "node ./src/ws7-implement/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'Existing site-spec job runs npm test (node --test) with working-directory packages/site-spec; test/ws7-implement tests are discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS7_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws7-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws7-implement/*.test.mjs',
  rootTestNote:
    'Root npm test covers src/ws*-define and standalone checks; the existing site-spec CI job runs the package test suite and automatically includes test/ws7-implement. No workflow or dependency edit is required.'
});
