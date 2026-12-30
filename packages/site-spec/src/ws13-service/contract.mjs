// WS13 service and story variant contract (M3 hub #313, work thread #357).
//
// Defines the five original WS13 variants, their typed item/props policy,
// accessible rendering policy, scoped-style contract, fixtures and wiring
// proposal. Pure ESM: no Node built-ins, DOM globals, network, callbacks or
// provider calls.

export const WS13_SCHEMA = 'launch-and-own/ws13-service';
export const WS13_VERSION = 1;
export const WS13_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws13-module-variants';
export const WS13_MODULE_VARIANTS_VERSION = 1;
export const WS13_MODULE_FIXTURES_SCHEMA = 'launch-and-own/ws13-module-fixtures';
export const WS13_MODULE_FIXTURES_VERSION = 1;
export const WS13_COMPOSITION_SCHEMA = 'launch-and-own/ws13-static-composition';
export const WS13_COMPOSITION_VERSION = 1;
export const WS13_RENDER_RESULT_SCHEMA = 'launch-and-own/ws13-render-result';
export const WS13_RENDER_RESULT_VERSION = 1;
export const WS13_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/ws13-design-export';
export const WS13_EXPORT_MANIFEST_VERSION = 1;
export const WS13_CATALOG_SCHEMA = 'launch-and-own/ws13-catalog';
export const WS13_CATALOG_VERSION = 1;
export const WS13_CLI_SCHEMA = 'launch-and-own/ws13-cli';
export const WS13_CLI_VERSION = 1;
export const WS13_DEMO_SCHEMA = 'launch-and-own/ws13-demo';
export const WS13_DEMO_VERSION = 1;
export const WS13_DEPENDENCY_PLAN_SCHEMA = 'launch-and-own/ws13-dependency-plan';
export const WS13_DEPENDENCY_PLAN_VERSION = 1;
export const WS13_EXPORT_NOTICE =
  'This WS13 static export manifest is not an approval or deployed website.';

export const WS13_MODULE_IDS = Object.freeze([
  'about.editorial',
  'services.image-grid',
  'services.list',
  'features.card-grid',
  'features.alternating'
]);

export function isWs13ModuleId(moduleId) {
  return typeof moduleId === 'string' && WS13_MODULE_IDS.includes(moduleId);
}

export const WS13_PROPS_MODES = Object.freeze({
  'about.editorial': 'spec-bound',
  'services.image-grid': 'spec-bound',
  'services.list': 'spec-bound',
  'features.card-grid': 'module-props',
  'features.alternating': 'module-props'
});

export const WS13_VARIANT_NOTES = Object.freeze({
  'about.editorial': Object.freeze({
    family: 'about',
    variant: 'editorial',
    propsMode: 'spec-bound',
    role: 'Magazine-style about spread with a measured prose column, quiet rules and a slim local CSS-only editorial rail.',
    accessibleControls:
      'Section h2 above a single measured prose column; the local media frame is a labelled region with service-name derived alt text and no interactive decoration.',
    fallback: 'Uses only validated spec.name and spec.about; a blank about omits the prose rather than inventing facts or quotes.'
  }),
  'services.image-grid': Object.freeze({
    family: 'services',
    variant: 'image-grid',
    propsMode: 'spec-bound',
    role: 'Responsive image-grid service cards pairing each validated spec service with a CSS-only local frame, numbered badge and title.',
    accessibleControls:
      'Section h2, card h3 titles, list semantics, and one labelled role=region frame per service with service-derived alt text. No remote or uploaded images.',
    fallback: 'Requires one to six validated spec.services; missing services are refused instead of inventing offerings.'
  }),
  'services.list': Object.freeze({
    family: 'services',
    variant: 'list',
    propsMode: 'spec-bound',
    role: 'Numbered editorial service rows with wide rules, large index markers and list semantics distinct from service grids.',
    accessibleControls:
      'Section h2 followed by a ul/li list in spec order with readable service titles and touch-safe row spacing.',
    fallback: 'Requires one to six validated spec.services; no descriptions, prices, durations or media frames are invented.'
  }),
  'features.card-grid': Object.freeze({
    family: 'features',
    variant: 'card-grid',
    propsMode: 'module-props',
    role: 'Uniform feature cards with optional eyebrow, h3 title and description built from typed repeatable feature items.',
    accessibleControls:
      'Section h2, optional intro copy, text-first card reading order and h3 card headings with no focusable decorative elements or animation.',
    fallback: 'Requires one to six closed feature items; an empty list shows a safe unavailable note instead of invented claims.'
  }),
  'features.alternating': Object.freeze({
    family: 'features',
    variant: 'alternating',
    propsMode: 'module-props',
    role: 'Alternating feature rows pairing typed copy with CSS-only local media frames on visibly alternating desktop sides.',
    accessibleControls:
      'Section h2, each row h3, DOM order stays copy then media in a labelled role=region frame with required alt text; CSS changes visual sides only.',
    fallback: 'Requires two to six closed feature_row items each with required alt text; missing items show a safe unavailable note.'
  })
});

export const WS13_ACCESSIBILITY_CONTRACT = Object.freeze({
  landmarks: 'Pages composed through WS13 keep one header, one main and one footer landmark plus the skip link to #main.',
  headings: 'One h1 per page; WS13 sections use h2 and WS13 cards/rows use h3; services rows use list semantics.',
  keyboard: 'WS13 variants emit no script-only controls; any action keeps the WS4 focus-visible ring and native keyboard focus.',
  touchTargets: 'Service rows and any actions keep density.touchTarget (>=44px) minimum spacing at every breakpoint.',
  reducedMotion:
    'WS13 adds no animation or autoplay; prefers-reduced-motion forces reduced duration/ease and removes transforms.',
  media:
    'Every CSS-only local frame is a labelled role=region with validated alt text; no img, picture, src, url(), remote request or file asset is emitted.',
  noFabricatedContent:
    'Renderers use only validated spec or module props; no invented service descriptions, feature claims, quotes, statistics or imagery.'
});

export const WS13_STYLE_CONTRACT = Object.freeze({
  strategy: 'root-scoped token-only supplemental CSS appended to WS4 generateScopedCss',
  scopedUnderRoot: true,
  tokensOnly: true,
  rawColors: false,
  breakpoints: Object.freeze({ narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 }),
  reducedMotionMedia: '(prefers-reduced-motion: reduce)',
  variants: Object.freeze({
    'about.editorial': Object.freeze({
      marker: '.lo-about.lo-content',
      summary: 'Editorial two-column spread at wide widths with a slim portrait local rail and quiet rules.'
    }),
    'services.image-grid': Object.freeze({
      marker: '.lo-services.lo-services-grid.lo-content',
      summary: 'One/two/three-column card grid with tactile framed local panels and numbered service titles.'
    }),
    'services.list': Object.freeze({
      marker: '.lo-services.lo-services-stack.lo-content',
      summary: 'Ordered editorial rows with large index markers, hairline dividers and no cards or media.'
    }),
    'features.card-grid': Object.freeze({
      marker: '.lo-facts .lo-grid',
      summary: 'Responsive one/two/three-column feature cards with accent top rules and calm gaps.'
    }),
    'features.alternating': Object.freeze({
      marker: '.lo-facts .lo-columns',
      summary: 'Stacked mobile media-then-copy rows and alternating desktop two-column bands without DOM reversal.'
    })
  })
});

export const WS13_CONTRACT = Object.freeze({
  schema: WS13_SCHEMA,
  version: WS13_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Implement about.editorial, services.image-grid, services.list, features.card-grid and features.alternating with original layouts, typed repeatable items and scoped styles.',
  specVersion: 2,
  variants: Object.freeze(WS13_MODULE_IDS.map(id => Object.freeze({
    id,
    ...WS13_VARIANT_NOTES[id]
  }))),
  registry: Object.freeze({
    id: 'launch-and-own/default-registry+ws13',
    extension: 'extendModuleRegistry(DEFAULT_MODULE_REGISTRY, WS13_MODULE_DESCRIPTORS)',
    selectedOnly:
      'The five variants are accepted only by the explicitly extended WS13 registry; DEFAULT_MODULE_REGISTRY stays unchanged at 14 and refuses them as unknown_module_id.'
  }),
  props: Object.freeze({
    placement:
      'Module entry { id, page?, props? }; module-level props are closed typed objects validated by WS5 validateSchemaValue against the registered descriptor schema.',
    specBound:
      'about.editorial, services.image-grid and services.list derive props only from validated spec.name/spec.about/spec.services and refuse module-level props.',
    moduleProps:
      'features.card-grid and features.alternating accept closed module-level props; items are bounded WS5 objectList schemas with safe text and required alt where media is framed.',
    builtins: 'Built-in module-level props are refused; built-in props continue to derive only from closed spec fields.'
  }),
  styles: WS13_STYLE_CONTRACT,
  composition: Object.freeze({
    target:
      'Deterministic offline static HTML bundles using the WS4 design system, WS5 validation/link/rules, WS6 shell renderers/metadata/SEO/local assets and WS3 safety validators.',
    boundary:
      'Frozen WS3 design manifest and WS6 validateForComposition currently reject module ids outside the 14 frozen variants (module_not_in_render_contract). WS13 therefore provides its own pure composition adapter and WS13-schema render/export records without editing shared files.',
    determinism: 'Same spec + scopeKey + origin + renderer registry produces byte-identical pages, manifest and SEO files.',
    noScopeKeyLeak: 'The opaque scopeKey derives instance IDs and is never emitted in HTML, CSS, manifests, errors or SEO.',
    scopedStyles: 'Generated WS4 root CSS plus WS13 token-only supplemental CSS validated with WS2 validateScopedCss.'
  }),
  fixtures: Object.freeze({
    moduleFixtureSchema: WS13_MODULE_FIXTURES_SCHEMA,
    moduleFixtureVersion: WS13_MODULE_FIXTURES_VERSION,
    siteFixtures: Object.freeze([
      'packages/site-spec/test/ws13-service/fixtures/site-spec-ws13.fieldnote.json',
      'packages/site-spec/test/ws13-service/fixtures/site-spec-ws13.signal.json'
    ]),
    moduleFixtures: 'packages/site-spec/test/ws13-service/fixtures/module-fixtures.json'
  }),
  assets: Object.freeze({
    pipeline: 'disabled-pending-asset-contract',
    assetPipeline: 'disabled-pending-asset-contract',
    enabled: false,
    status: 'disabled-pending-asset-contract',
    externalRequests: Object.freeze([]),
    fileAssets: Object.freeze([]),
    mediaStrategy: 'CSS-only responsive local frames via WS4 renderMedia, recorded with remote:false and src:null'
  }),
  accessibility: WS13_ACCESSIBILITY_CONTRACT,
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ws12Independent: true,
    ws14Independent: true,
    ws15Independent: true,
    ws16Independent: true,
    ws17Independent: true,
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws13-service/**',
      'packages/site-spec/test/ws13-service/**'
    ]),
    wiringOwner:
      'Wiring stream links the slice; WS13 owns only packages/site-spec/src/ws13-service/** and packages/site-spec/test/ws13-service/**.',
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false
  })
});

export const WS13_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws13-dependencies',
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
  secondPublishingStack: false,
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)'
});

// Exact proposals for the wiring stream. WS13 does not edit shared files.
export const WS13_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS13 pure service/story slice from the package source entry point.',
    before: "export * from './ws10-independent/index.mjs';\n",
    after:
      "export * from './ws10-independent/index.mjs';\n" +
      "export * from './ws13-service/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS13 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws10": "./src/ws10-independent/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",'
    ].join('\n'),
    after: [
      '    "./ws10": "./src/ws10-independent/index.mjs",',
      '    "./ws13": "./src/ws13-service/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Add the scoped WS13 CLI script.',
    before: [
      '    "ws10": "node ./src/ws10-independent/cli.mjs"',
      '  }'
    ].join('\n'),
    after: [
      '    "ws10": "node ./src/ws10-independent/cli.mjs",',
      '    "ws13": "node ./src/ws13-service/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what:
      'The existing site-spec job already runs npm test (node --test) in packages/site-spec, so test/ws13-service/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS13_CLI_WIRING_PATCH = Object.freeze({
  file: 'packages/site-spec/package.json',
  script: 'node ./src/ws13-service/cli.mjs',
  export: './src/ws13-service/index.mjs',
  note: 'The wiring stream adds the ws13 script and ./ws13 export; CLI itself runs from its scoped path without shared edits.'
});

export const WS13_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws13-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws13-service/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The site-spec CI job runs the package test suite; WS13 tests under test/ws13-service are discovered without workflow, package-dependency or root-script changes.'
});
