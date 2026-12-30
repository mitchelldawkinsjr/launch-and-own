// WS12 shell and hero variant contract (M3 hub #313, work thread #356).
//
// Owns exactly five original variants: navigation.centered,
// navigation.overlay, footer.multi-column, hero.centered and hero.slider.
// Pure data only: no Node built-ins, DOM globals, network, provider calls or
// shared-file edits.

export const WS12_SCHEMA = 'launch-and-own/ws12-shell';
export const WS12_VERSION = 1;
export const WS12_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws12-module-variants';
export const WS12_MODULE_VARIANTS_VERSION = 1;
export const WS12_MODULE_FIXTURES_SCHEMA = 'launch-and-own/ws12-module-fixtures';
export const WS12_MODULE_FIXTURES_VERSION = 1;
export const WS12_VALIDATION_SCHEMA = 'launch-and-own/ws12-validation';
export const WS12_VALIDATION_VERSION = 1;
export const WS12_COMPOSITION_SCHEMA = 'launch-and-own/ws12-static-composition';
export const WS12_COMPOSITION_VERSION = 1;
export const WS12_RENDER_RESULT_SCHEMA = 'launch-and-own/ws12-render-result';
export const WS12_RENDER_RESULT_VERSION = 1;
export const WS12_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/design-export';
export const WS12_EXPORT_MANIFEST_VERSION = 1;
export const WS12_EXPORT_NOTICE = 'This design export manifest is not an approval or deployed website.';
export const WS12_CATALOG_SCHEMA = 'launch-and-own/ws12-catalog';
export const WS12_CATALOG_VERSION = 1;
export const WS12_FIXTURE_SCHEMA = 'launch-and-own/ws12-module-fixtures';
export const WS12_FIXTURE_VERSION = 1;
export const WS12_CLI_SCHEMA = 'launch-and-own/ws12-cli';
export const WS12_CLI_VERSION = 1;
export const WS12_DEMO_SCHEMA = 'launch-and-own/ws12-demo';
export const WS12_DEMO_VERSION = 1;

export const WS12_VARIANT_IDS = Object.freeze([
  'navigation.centered',
  'navigation.overlay',
  'footer.multi-column',
  'hero.centered',
  'hero.slider'
]);

export const WS12_VARIANT_SET = new Set(WS12_VARIANT_IDS);

export const WS12_VARIANTS = Object.freeze({
  'navigation.centered': Object.freeze({
    id: 'navigation.centered',
    family: 'navigation',
    variant: 'centered',
    kind: 'shell',
    shellSlot: 'header',
    order: 'first',
    label: 'Centered navigation',
    description: 'Centered brand above balanced inline route/section links with a calm current-page state.',
    classes: Object.freeze(['lo-header', 'lo-header-centered']),
    bindings: Object.freeze(['name']),
    propsMode: 'spec-bound',
    requiredContentFields: Object.freeze([]),
    mediaStrategy: 'none'
  }),
  'navigation.overlay': Object.freeze({
    id: 'navigation.overlay',
    family: 'navigation',
    variant: 'overlay',
    kind: 'shell',
    shellSlot: 'header',
    order: 'first',
    label: 'Overlay navigation',
    description: 'Brand-led header with a native disclosure panel that overlays the page on mobile and opens inline on wide screens.',
    classes: Object.freeze(['lo-header', 'lo-header-bar']),
    bindings: Object.freeze(['name']),
    propsMode: 'spec-bound',
    requiredContentFields: Object.freeze([]),
    mediaStrategy: 'none'
  }),
  'footer.multi-column': Object.freeze({
    id: 'footer.multi-column',
    family: 'footer',
    variant: 'multi-column',
    kind: 'shell',
    shellSlot: 'footer',
    order: 'last',
    label: 'Multi-column footer',
    description: 'Footer with brand block and grouped columns of validated route, section and contact actions.',
    classes: Object.freeze(['lo-footer', 'lo-footer-columns']),
    bindings: Object.freeze(['name']),
    propsMode: 'spec-bound',
    requiredContentFields: Object.freeze([]),
    mediaStrategy: 'none'
  }),
  'hero.centered': Object.freeze({
    id: 'hero.centered',
    family: 'hero',
    variant: 'centered',
    kind: 'content',
    shellSlot: null,
    order: 'first-content',
    label: 'Centered hero',
    description: 'Centered typographic hero statement with balanced measures and an optional local CSS-only visual band.',
    classes: Object.freeze(['lo-hero', 'lo-hero-editorial', 'lo-section']),
    bindings: Object.freeze(['name', 'tagline', 'about']),
    propsMode: 'spec-bound',
    requiredContentFields: Object.freeze([]),
    mediaStrategy: 'css-only-local-frame'
  }),
  'hero.slider': Object.freeze({
    id: 'hero.slider',
    family: 'hero',
    variant: 'slider',
    kind: 'content',
    shellSlot: null,
    order: 'first-content',
    label: 'Manual hero slider',
    description: 'Keyboard-operable hero slider with manual slide controls, one h1 and zero autoplay or forced motion.',
    classes: Object.freeze(['lo-hero', 'lo-section']),
    bindings: Object.freeze(['heading', 'intro', 'slides']),
    propsMode: 'module-props',
    requiredContentFields: Object.freeze([]),
    mediaStrategy: 'css-only-local-frame'
  })
});

export const WS12_SLIDER_BEHAVIOR = Object.freeze({
  policy: 'manual-only',
  autoplay: false,
  timerAdvancement: false,
  loops: false,
  pauseControl: 'not-emitted-manual-only',
  pauseRequirement:
    'Manual-only controls satisfy accessible pause by never advancing on their own. Any future owner-approved autoplay must add a real keyboard-operable pause control first; a fake pause button is prohibited.',
  controls: Object.freeze(['visible slide-jump anchors', 'per-slide previous/next anchors']),
  reducedMotion:
    'No smooth-scrolling, animation or autoplay property is emitted; prefers-reduced-motion: reduce forces 0ms/linear transitions and removes transforms.'
});

export const WS12_ACCESSIBILITY_CONTRACT = Object.freeze({
  landmarks:
    'Every page keeps one header banner, one main landmark, one footer contentinfo and the skip link to #main before the header.',
  navigation:
    'Navigation is a nav[aria-label="Main navigation"] with validated route/section links and aria-current="page" on the current page link. Mobile uses a native details/summary disclosure; desktop renders inline links. No script, hover-only menu or focus trap.',
  footer:
    'Footer columns are labeled groups built only from emitted routes, section anchors and a validated contactEmail. Empty groups are omitted.',
  headings:
    'hero.centered and hero.slider are first-content modules with exactly one h1. hero.slider slide titles use h2 headings.',
  slider:
    'Each slide is an article region with an id, visible h2 title, body copy and a CSS-only local frame using the required alt text. Slide-jump and previous/next anchors are native focusable links with visible focus rings and >=44px targets.',
  touchTargets: 'Actions and disclosure summaries keep density.touchTarget (>=44px) at every breakpoint.',
  reducedMotion: 'WS4 prefers-reduced-motion rules plus WS12 supplemental rules remove transforms and force 0ms/linear transitions; no smooth-scrolling property is emitted.',
  noHiddenByDefault:
    'All slide content is present in DOM order without script. Navigation links exist in both the desktop inline group and the mobile disclosure, with one hidden by CSS per breakpoint.',
  noRemoteAssets:
    'hero.centered and hero.slider use CSS-only local responsive frames with role="region" labels and no img, picture, src, url() or remote request.',
  noFabricatedContent:
    'Navigation and footer emit only validated routes, section anchors and contactEmail. Hero copy is validated spec/props text only; no invented business claims are generated.'
});

export const WS12_BEHAVIOR_CONTRACT = Object.freeze({
  schema: 'launch-and-own/ws12-behavior',
  version: 1,
  keyboard: Object.freeze({
    skipLink: '#main',
    navigationLandmark: 'nav[aria-label="Main navigation"]',
    currentPageAttribute: 'aria-current="page"',
    disclosure: 'details/summary (native Enter/Space toggle)',
    focusRingToken: 'focus.ring',
    focusRingVar: 'var(--lo-focus-ring)',
    inverseFocusRingVar: 'var(--lo-text-inverse)',
    focusVisibleSelector: ':focus-visible',
    focusOutline: '3px solid var(--lo-focus-ring)',
    touchTargetToken: 'density.touchTarget',
    touchTargetMinimumPx: 44,
    rules: Object.freeze([
      'Every page starts with a skip link to #main before the header landmark.',
      'Navigation is plain anchors and native details/summary; no script, keyboard trap, hover-only control or fake button.',
      'The current page/section link carries aria-current="page" when it targets the current page.',
      'Slider controls are native anchors that target deterministic slide ids derived from the validated instance id.',
      'Focus-visible rings use focus.ring on standard surfaces and text.inverse on inverse footer surfaces.'
    ])
  }),
  mobile: Object.freeze({
    base: 'single-column mobile-first layout with native disclosure navigation',
    narrowMaxPx: 640,
    mediumMinPx: 720,
    wideMinPx: 1024,
    rules: Object.freeze([
      'Below 720px navigation.centered and navigation.overlay hide the inline link group and expose the native details/summary Menu disclosure; overlay opens as an anchored panel without trapping focus.',
      'At >=720px the inline link group is shown and the disclosure is hidden; navigation.centered centers brand above links, navigation.overlay keeps a single-row bar.',
      'footer.multi-column stacks brand and groups at <=640px, uses two columns >=720px and three group columns >=1024px.',
      'hero.slider uses an overflow-x auto scroll-snap track with responsive slide widths and min-width: 0 so no page horizontal overflow occurs at 375/768/1440.',
      'Reduced motion forces 0ms/linear durations and removes transforms; no smooth-scrolling, animation or autoplay property is emitted.'
    ])
  }),
  slider: WS12_SLIDER_BEHAVIOR,
  reducedMotion: Object.freeze({
    mediaQuery: '(prefers-reduced-motion: reduce)',
    durationVar: 'var(--lo-motion-reduced-duration)',
    easeVar: 'var(--lo-motion-reduced-ease)'
  })
});

export const WS12_CONTRACT = Object.freeze({
  schema: WS12_SCHEMA,
  version: WS12_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Implement navigation.centered, navigation.overlay, footer.multi-column, hero.centered and hero.slider as original shell/hero variants with responsive native mobile navigation and a manual-only keyboard-operable slider that never autoplays or forces motion.',
  specVersion: 2,
  variants: WS12_VARIANT_IDS,
  variantCount: WS12_VARIANT_IDS.length,
  mode: 'launch-and-own/ws12-shell-registry over frozen WS2/WS3 tokens, WS4 primitives, WS5 validator and WS6 metadata/dependencies',
  behavior: WS12_BEHAVIOR_CONTRACT,
  accessibility: WS12_ACCESSIBILITY_CONTRACT,
  validation: Object.freeze({
    registry:
      'Only the five WS12 variants are registered in WS12_MODULE_REGISTRY; modules outside this set are refused.',
    props:
      'Spec-bound variants reuse WS5 schema validation, WS3 safe-text rules and WS2 legacy defaults; hero.slider uses a closed WS5 objectList schema with 2-4 slides and required alt text. Unknown props and module props on spec-bound variants are refused.',
    pages:
      'Every composed page passes frozen WS3 validateRenderedHtml and WS2 validateScopedCss with resolved token vars, deterministic WS5 instance IDs, WS5 internal-link validation and explicit slide-anchor validation.',
    exportEvidence:
      'Export manifests carry WS2 spec digest and provenance without customer copy or scopeKey and are refused when stale or substituted.'
  }),
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws12-shell/**',
      'packages/site-spec/test/ws12-shell/**'
    ]),
    ws11AssignedPath: 'packages/site-spec/src/ws12-shell-hero/**',
    implementedPath: 'packages/site-spec/src/ws12-shell/**',
    scopePathNote:
      'The task scope globs for this workstream are packages/site-spec/{src,test}/ws12-shell/**; the wiring/WS17 reconciliation stream owns any path alias to the WS11 plan path.',
    runtimeChanges: Object.freeze([]),
    providerCalls: Object.freeze([]),
    networkRequired: false
  }),
  notice: 'WS12 variant composition is offline static output only; it is not an approval or a deployed website.'
});

export const WS12_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws12-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws11-confirm@1'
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
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)',
  publicationBoundary: 'Offline static composition only; no route, Worker, binding, migration, provider write or second publishing path.'
});

// Exact minimal proposals for the wiring stream. WS12 does not edit shared files.
export const WS12_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS12 pure shell/hero slice from the package source entry point after the existing WS10 export.',
    before: "export * from './ws10-independent/index.mjs';\n",
    after: "export * from './ws10-independent/index.mjs';\nexport * from './ws12-shell/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS12 export and scoped CLI script without adding dependencies or workspaces.',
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
      '    "./ws12": "./src/ws12-shell/index.mjs"',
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
      '    "ws12": "node ./src/ws12-shell/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'Existing site-spec job runs npm test (node --test) with working-directory packages/site-spec; test/ws12-shell tests are discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS12_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws12-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws12-shell/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The site-spec CI job runs the package test suite; WS12 tests under test/ws12-shell are discovered without workflow, package-dependency or root-script changes.'
});
