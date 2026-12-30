// WS8 content variant contract (M2 hub #313, work thread #334).
//
// Defines the five original WS8 content variants, their accessible rendering
// policy, validated fixture formats and the scoped wiring patch for shared
// package files. Pure ESM: no Node built-ins, DOM globals, network or provider
// calls.

export const WS8_SCHEMA = 'launch-and-own/ws8-implement';
export const WS8_VERSION = 1;
export const WS8_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws8-module-variants';
export const WS8_MODULE_VARIANTS_VERSION = 1;
export const WS8_MODULE_FIXTURES_SCHEMA = 'launch-and-own/ws8-module-fixtures';
export const WS8_MODULE_FIXTURES_VERSION = 1;
export const WS8_COMPOSITION_SCHEMA = 'launch-and-own/ws8-static-composition';
export const WS8_COMPOSITION_VERSION = 1;
export const WS8_RENDER_RESULT_SCHEMA = 'launch-and-own/ws8-render-result';
export const WS8_RENDER_RESULT_VERSION = 1;
export const WS8_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/ws8-design-export';
export const WS8_EXPORT_MANIFEST_VERSION = 1;
export const WS8_CATALOG_SCHEMA = 'launch-and-own/ws8-catalog';
export const WS8_CATALOG_VERSION = 1;
export const WS8_CLI_SCHEMA = 'launch-and-own/ws8-cli';
export const WS8_CLI_VERSION = 1;
export const WS8_DEPENDENCY_PLAN_SCHEMA = 'launch-and-own/ws8-dependency-plan';
export const WS8_DEPENDENCY_PLAN_VERSION = 1;
export const WS8_EXPORT_NOTICE = 'This WS8 static export manifest is not an approval or deployed website.';

export const WS8_MODULE_IDS = Object.freeze([
  'cta.banner',
  'faq.accordion',
  'testimonials.quote-grid',
  'gallery.grid',
  'contact.contact-details'
]);

export const WS8_VARIANT_NOTES = Object.freeze({
  'cta.banner': Object.freeze({
    family: 'cta',
    variant: 'banner',
    role: 'Full-width inverse call-to-action band with one validated route, fragment or mailto action.',
    accessibleControls: 'Uses the WS4 lo-action link primitive and inverse-band focus ring; omits the action rather than inventing a destination.',
    fallback: 'Heading falls back to the validated business tagline then the business name; an omitted description emits no copy.'
  }),
  'faq.accordion': Object.freeze({
    family: 'faq',
    variant: 'accordion',
    role: 'Ordered question-and-answer disclosure stack with a heading hierarchy and optional contact action.',
    accessibleControls:
      'All answers stay visible and keyboard/screen-reader reachable without script or hidden-by-default content; questions are h3 headings inside articles; the optional Ask a question action uses the validated contact destination.',
    fallback: 'At least one validated question/answer item is required; no placeholder answers are invented.'
  }),
  'testimonials.quote-grid': Object.freeze({
    family: 'testimonials',
    variant: 'quote-grid',
    role: 'Responsive grid of attributed quote cards.',
    accessibleControls: 'Each quote is an article/list card with visible attribution text and plain escaped copy; no carousel, autoplay or animation.',
    fallback: 'At least one validated quote and attribution is required; no testimonial is fabricated.'
  }),
  'gallery.grid': Object.freeze({
    family: 'gallery',
    variant: 'grid',
    role: 'Responsive grid of CSS-only local responsive media frames with escaped alt/label/caption text.',
    accessibleControls:
      'Each frame is a labelled region or media frame with non-empty alt text, optional eyebrow label and caption; no img, remote URL, file asset or script is emitted.',
    fallback: 'At least one validated item with alt text is required; no remote or uploaded asset is invented.'
  }),
  'contact.contact-details': Object.freeze({
    family: 'contact',
    variant: 'contact-details',
    role: 'Contact details panel showing the validated business name and public contactEmail via a mailto action.',
    accessibleControls: 'Uses the WS4 focus-visible action primitive; the mailto link only references the validated spec contactEmail.',
    fallback: 'When contactEmail is blank the panel states that contact details are available on request; no phone, address or email is invented.'
  })
});

export const WS8_ACCESSIBILITY_CONTRACT = Object.freeze({
  landmarks: 'Pages composed through WS8 keep one header, one main and one footer landmark plus the skip link to #main.',
  headings: 'One h1 per page; module headings use h2; FAQ questions and contact business name use h3 without skipping levels.',
  keyboard:
    'Interactive controls are semantic links (lo-action) with visible :focus-visible rings from the WS4 scoped stylesheet; no script-only controls, no tabindex tricks and no mouse-only handlers.',
  touchTargets: 'Actions keep the WS4 density.touchTarget (>=44px) minimum at every breakpoint.',
  reducedMotion: 'WS4 prefers-reduced-motion rules force 0ms transitions and remove transforms; WS8 adds no animation.',
  noHiddenByDefault: 'WS8 does not hide FAQ answers behind script-only or hover-only controls; all content remains readable without JavaScript.',
  noRemoteAssets: 'Gallery items use CSS-only responsive frames with role="region" labels and no img, picture, src, url() or remote request.',
  noFabricatedContent: 'Renderers use validated copy/defaults or safe omission/placeholder text only; contact details and testimonials are never invented.'
});

export const WS8_CONTRACT = Object.freeze({
  schema: WS8_SCHEMA,
  version: WS8_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Implement cta.banner, faq.accordion, testimonials.quote-grid, gallery.grid and contact.contact-details with validated fixtures and accessible controls, independent of WS7.',
  specVersion: 2,
  variants: Object.freeze(WS8_MODULE_IDS.map(id => Object.freeze({
    id,
    ...WS8_VARIANT_NOTES[id]
  }))),
  registry: Object.freeze({
    id: 'launch-and-own/default-registry+ws8',
    extension: 'extendModuleRegistry(DEFAULT_MODULE_REGISTRY, WS8_MODULE_DESCRIPTORS)',
    selectedOnly: 'The five variants are accepted only by the explicitly extended WS8 registry; DEFAULT_MODULE_REGISTRY is unchanged and refuses them as unknown_module_id.'
  }),
  props: Object.freeze({
    placement: 'module entry { id, page?, props? }; module-level props are closed typed objects validated by WS5 validateSchemaValue against the registered descriptor schema.',
    builtins: 'Module-level props are refused for the 14 frozen WS2/WS3 variants; built-in props continue to derive only from the closed spec fields.',
    existingSpecBindings: 'cta.banner binds optional tagline/contactEmail; contact.contact-details binds name/contactEmail; renderers read the validated normalized spec and never accept extra spec keys.'
  }),
  composition: Object.freeze({
    target: 'Deterministic offline static HTML bundles using the WS4 design system, WS5 validation/link rules, WS6 shell/renderers/metadata/SEO helpers and WS3 HTML/CSS safety validators.',
    boundary:
      'Frozen WS3 design manifest and WS6 validateForComposition currently reject module ids outside the 14 frozen variants (module_not_in_render_contract). WS8 therefore provides its own pure composition adapter and WS8-schema render/export records without editing shared files; the wiring stream/owner can extend the frozen manifest later.',
    determinism: 'Same spec + scopeKey + contactForm + origin + renderer registry produces byte-identical pages, manifest and SEO files.',
    noScopeKeyLeak: 'The opaque scopeKey is used only to derive instance IDs and is never emitted in HTML, CSS, manifests, errors or SEO.'
  }),
  fixtures: Object.freeze({
    moduleFixtureSchema: WS8_MODULE_FIXTURES_SCHEMA,
    moduleFixtureVersion: WS8_MODULE_FIXTURES_VERSION,
    siteFixtures: Object.freeze([
      'packages/site-spec/test/ws8-implement/fixtures/site-spec-ws8.fieldnote.json',
      'packages/site-spec/test/ws8-implement/fixtures/site-spec-ws8.signal.json'
    ]),
    moduleFixtures: 'packages/site-spec/test/ws8-implement/fixtures/module-fixtures.json'
  }),
  assets: Object.freeze({
    pipeline: 'disabled-pending-asset-contract',
    assetPipeline: 'disabled-pending-asset-contract',
    enabled: false,
    status: 'disabled-pending-asset-contract',
    externalRequests: Object.freeze([]),
    fileAssets: Object.freeze([]),
    galleryStrategy: 'CSS-only responsive media frames via WS4 renderMedia, recorded with remote:false and src:null'
  }),
  accessibility: WS8_ACCESSIBILITY_CONTRACT,
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ws7Independent: true,
    wiringOwner: 'wiring stream links the slice; WS8 owns only packages/site-spec/src/ws8-implement/** and packages/site-spec/test/ws8-implement/**',
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false
  })
});

export const WS8_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws8-dependencies',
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
  nodeOnlyAdapters: Object.freeze(['./cli.mjs', './demo.mjs']),
  networkRequiredForRendering: false,
  assetPipeline: 'disabled-pending-asset-contract',
  ws7Coupled: false,
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)'
});

// Exact proposals for the wiring stream. WS8 does not edit shared files.
export const WS8_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS8 pure content variant slice from the package source entry point.',
    before: "export * from './router.mjs';\n",
    after: "export * from './router.mjs';\nexport * from './ws8-implement/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS8 export and scoped CLI script without adding dependencies or workspaces.',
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
      '    "./ws8": "./src/ws8-implement/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws8": "node ./src/ws8-implement/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job already runs npm test (node --test) in packages/site-spec, so test/ws8-implement/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS8_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws8-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws8-implement/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The site-spec CI job runs the package test suite; WS8 tests under test/ws8-implement are discovered without workflow, package-dependency or root-script changes.'
});
