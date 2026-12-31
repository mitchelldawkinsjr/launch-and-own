// WS18 industry presets contract (M4 hub #313).
//
// Four editable industry demo specs (nonprofit, home services,
// wellness/creator and professional services) composed from the same
// reconciled 35-variant catalog (WS17) and the frozen 63-token WS4 brand token
// system. Every demo uses clearly fictional demo data, licensed local
// CSS-only media metadata and no remote/uploaded assets, routes, Worker
// imports, bindings, migrations or release-matrix changes.

export const WS18_SCHEMA = 'launch-and-own/ws18-industry';
export const WS18_VERSION = 1;
export const WS18_VALIDATION_SCHEMA = 'launch-and-own/ws18-validation';
export const WS18_VALIDATION_VERSION = 1;
export const WS18_COMPOSITION_SCHEMA = 'launch-and-own/ws18-static-composition';
export const WS18_COMPOSITION_VERSION = 1;
export const WS18_RENDER_RESULT_SCHEMA = 'launch-and-own/ws18-render-result';
export const WS18_RENDER_RESULT_VERSION = 1;
export const WS18_CATALOG_SCHEMA = 'launch-and-own/ws18-catalog';
export const WS18_CATALOG_VERSION = 1;
export const WS18_CLI_SCHEMA = 'launch-and-own/ws18-cli';
export const WS18_CLI_VERSION = 1;
export const WS18_DEMO_SCHEMA = 'launch-and-own/ws18-demo';
export const WS18_DEMO_VERSION = 1;
export const WS18_EXPORT_NOTICE =
  'This WS18 industry preset output is an offline editable demo, not an approval, deployment or live customer website.';

export const WS18_INDUSTRY_IDS = Object.freeze([
  'nonprofit',
  'home-services',
  'wellness-creator',
  'professional-services'
]);

export const WS18_INDUSTRY_PRESET_SET = new Set(WS18_INDUSTRY_IDS);

// Four distinct original visual directions on top of the frozen fieldnote /
// signal presets and 63 brand tokens. Each keeps its own accent, color mode,
// density and composition rhythm; no new tokens or templates are introduced.
export const WS18_INDUSTRY_PRESETS = Object.freeze([
  Object.freeze({
    id: 'nonprofit',
    label: 'Nonprofit',
    description: 'Single-page community trust demo with a warm paper journal direction, centered classic navigation, story-first ordering and a banner CTA.',
    visualDirection: 'Warm editorial community journal: paper surfaces, bookish serif display, green accent, calm single-page narrative with story before programs.',
    appearance: Object.freeze({ preset: 'fieldnote', colorMode: 'light', density: 'comfortable' }),
    branding: Object.freeze({
      name: 'Lantern Square Community Trust',
      accent: '#1f5d46',
      accentForeground: '#ffffff',
      focusRing: '#0b5cad'
    }),
    fixture: 'fixtures/industry-nonprofit.json',
    scopeKey: 'site:ws18-nonprofit',
    origin: 'https://lantern-square.example',
    layout: 'single-page',
    shell: Object.freeze(['navigation.classic', 'footer.simple']),
    primaryCtaModule: 'cta.banner',
    demoEmail: 'hello@lantern-square.example'
  }),
  Object.freeze({
    id: 'home-services',
    label: 'Home services',
    description: 'Multi-page trades crew demo with a dark precision-studio direction, overlay navigation, service/project proof and a split CTA.',
    visualDirection: 'Dark precision studio: mineral surfaces, geometric sans, compact grids, orange action accent and technical service/project metadata.',
    appearance: Object.freeze({ preset: 'signal', colorMode: 'dark', density: 'compact' }),
    branding: Object.freeze({
      name: 'Copper Latch Home Services',
      accent: '#d9652b',
      accentForeground: '#141414',
      focusRing: '#7fd4ff'
    }),
    fixture: 'fixtures/industry-home-services.json',
    scopeKey: 'site:ws18-home-services',
    origin: 'https://copper-latch.example',
    layout: 'multi-page',
    shell: Object.freeze(['navigation.overlay', 'footer.multi-column']),
    primaryCtaModule: 'cta.split',
    demoEmail: 'bookings@copper-latch.example'
  }),
  Object.freeze({
    id: 'wellness-creator',
    label: 'Wellness / creator',
    description: 'Multi-page studio demo with a dark editorial fieldnote direction, centered navigation, a manual hero slider, pricing, testimonial carousel and a split contact panel.',
    visualDirection: 'Dark warm editorial studio: deep green paper field, serif display, rose accent, generous prose measure and manual-only slider/carousel controls.',
    appearance: Object.freeze({ preset: 'fieldnote', colorMode: 'dark', density: 'comfortable' }),
    branding: Object.freeze({
      name: 'Stillwater Studio & Circle',
      accent: '#f0a8c0',
      accentForeground: '#1a0e14',
      focusRing: '#9fe0ff'
    }),
    fixture: 'fixtures/industry-wellness-creator.json',
    scopeKey: 'site:ws18-wellness-creator',
    origin: 'https://stillwater-studio.example',
    layout: 'multi-page',
    shell: Object.freeze(['navigation.centered', 'footer.multi-column']),
    primaryCtaModule: 'cta.split',
    demoEmail: 'hello@stillwater-studio.example'
  }),
  Object.freeze({
    id: 'professional-services',
    label: 'Professional services',
    description: 'Multi-page advisory demo with a light precision-studio direction, classic navigation, credentials, pricing, FAQ and a split contact panel.',
    visualDirection: 'Light precision studio: cool mineral surfaces, geometric sans, compact structured grids, navy accent and credential/pricing-first hierarchy.',
    appearance: Object.freeze({ preset: 'signal', colorMode: 'light', density: 'compact' }),
    branding: Object.freeze({
      name: 'Northline Advisory Collective',
      accent: '#0b3a67',
      accentForeground: '#ffffff',
      focusRing: '#0b5cad'
    }),
    fixture: 'fixtures/industry-professional-services.json',
    scopeKey: 'site:ws18-professional-services',
    origin: 'https://northline-advisory.example',
    layout: 'multi-page',
    shell: Object.freeze(['navigation.classic', 'footer.simple']),
    primaryCtaModule: 'cta.banner',
    demoEmail: 'hello@northline-advisory.example'
  })
]);

export const WS18_PRESET_BY_ID = Object.freeze(Object.fromEntries(
  WS18_INDUSTRY_PRESETS.map(preset => [preset.id, preset])
));

export const WS18_VIEWPORTS = Object.freeze([
  Object.freeze({ id: 'mobile', width: 375, height: 900 }),
  Object.freeze({ id: 'tablet', width: 768, height: 1024 }),
  Object.freeze({ id: 'desktop', width: 1440, height: 1000 })
]);

export const WS18_BREAKPOINTS = Object.freeze({
  narrowMaxPx: 640,
  mediumMinPx: 720,
  wideMinPx: 1024
});

export const WS18_LIMITS = Object.freeze({
  maxModulesPerSpec: 40,
  maxContentModulesPerPage: 12,
  maxHeroPerPage: 1,
  maxContactPerPage: 1
});

export const WS18_ACCESSIBILITY_CONTRACT = Object.freeze({
  widths: Object.freeze(WS18_VIEWPORTS.map(entry => entry.width)),
  landmarks: 'Every page keeps one header banner, one main landmark, one footer contentinfo and the skip link to #main before the header.',
  headings: 'Exactly one h1 per page from a hero, page-introduction banner or shell heading; section headings follow h2/h3 order.',
  navigation:
    'Navigation is responsive: WS12 centered/overlay headers use a native keyboard-operable details/summary disclosure below 720px and inline links above; WS7 classic navigation wraps and stacks below 640px. Current page carries aria-current="page" on multi-page demos; single-page anchors point to emitted section ids.',
  primaryCta:
    'Every demo index includes one accessible primary CTA (cta.banner or cta.split) rendered as a native focusable anchor with a descriptive action label and a validated destination (mailto on the single-page demo, /contact/ on multi-page demos).',
  touchTargets: 'Links and disclosure summaries keep density.touchTarget (>=44px) at every breakpoint.',
  focus: 'All links, disclosures and form controls keep :focus-visible outlines using the brand focus.ring token.',
  reducedMotion:
    'The shared scoped stylesheet includes prefers-reduced-motion: reduce rules forcing 0ms/linear transitions and removing transforms; hero.slider and testimonials.carousel are manual-only with no autoplay.',
  noRemoteAssets:
    'No img, picture, script, iframe, link, src attribute, url() or external request is emitted. Media is CSS-only local responsive framing.',
  noOverflow: 'Mobile-first layouts use min-width: 0, wrapping and media queries at 640px, 720px and 1024px for 375/768/1440 viewports.'
});

export const WS18_ASSET_POLICY = Object.freeze({
  schema: 'launch-and-own/ws18-asset-policy',
  version: 1,
  assetPipeline: 'disabled-pending-asset-contract',
  representation: 'css-only-local-responsive-frames',
  licensedRightsValue: 'licensed',
  rightsValues: Object.freeze(['owned', 'licensed', 'permission-granted']),
  demoLicense: 'fictional-demo-license',
  requirement:
    'Every demo includes clearly fictional licensed media metadata (rights: "licensed" with fictional attribution and alt text) on media-bearing catalog variants; frames are local CSS-only placeholders and never reference remote or uploaded files.',
  noRemoteFiles: true,
  noUploadedFiles: true
});

export const WS18_DEMO_DATA_POLICY = Object.freeze({
  fictional: true,
  reservedEmailDomain: '.example',
  reservedWebsiteDomain: '.example',
  statement:
    'All organizations, people, quotes, metrics, prices and emails in WS18 fixtures are clearly fictional demo data using reserved .example addresses; no real customer, endorsement or contact detail is represented.'
});

export const WS18_COMPOSITION_RULES = Object.freeze({
  catalog:
    'All modules come from the reconciled WS17 35-variant catalog (WS17_MODULE_REGISTRY / WS17_RENDERERS) without copying templates, renderers or styles.',
  brandTokens:
    'Every demo resolves one of the two frozen WS4 presets with light/dark mode, density and branding overrides validated against the 63-token contrast contract; no new tokens or raw colors are added.',
  editableSpec:
    'Each demo is an explicit version:2 JSON site spec with closed fields (name, tagline, about, services, contactEmail, preset, colorMode, density, layout, branding, industry, modules) that can be edited and re-validated/re-composed through the pure API or CLI.',
  layout:
    'Single-page emits only the index route with section anchors; multi-page emits index/about/services/contact routes with route navigation. Every page keeps one header, one main, one footer, one h1 and validated internal links.',
  shell: 'Exactly one WS17 header shell first and one WS17 footer shell last.',
  media:
    'Media-bearing modules use local CSS-only frames with accessible alt text; explicit rights metadata on WS14/WS16 variants uses "licensed" for fictional demo assets.',
  noContactFormSubmission:
    'contact.split-form is composed without an approved contact adapter: it renders the honest unavailable notice and a validated mailto link for the fictional .example address, never a form or fake success text.'
});

export const WS18_CONTRACT = Object.freeze({
  schema: WS18_SCHEMA,
  version: WS18_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Industry presets for nonprofit, home services, wellness/creator and professional services with distinct original visual directions using the same 35-variant catalog and brand tokens, clearly fictional demo data and licensed assets, responsive navigation, accessible primary CTA and editable site specs.',
  industryIds: WS18_INDUSTRY_IDS,
  presets: WS18_INDUSTRY_PRESETS,
  compositionRules: WS18_COMPOSITION_RULES,
  accessibility: WS18_ACCESSIBILITY_CONTRACT,
  assetPolicy: WS18_ASSET_POLICY,
  demoDataPolicy: WS18_DEMO_DATA_POLICY,
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws18-industry/**',
      'packages/site-spec/test/ws18-industry/**'
    ]),
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false,
    providerCalls: Object.freeze([]),
    networkRequired: false,
    secondPublishingStack: false,
    reuse:
      'Reuses WS17 reconciled descriptors/renderers, WS7/WS12/WS13/WS15/WS16 scoped style builders, WS4 design-system tokens/primitives, WS5 instance/link/schema helpers, WS6 metadata/SEO/local-asset helpers and WS2/WS3 safety validators.'
  }),
  notice: WS18_EXPORT_NOTICE
});

export const WS18_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws18-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1',
    'ws12-shell@1',
    'ws13-service@1',
    'ws14-trust@1',
    'ws15-conversion@1',
    'ws16-people@1',
    'ws17-registry@1'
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

// Exact minimal proposals for the wiring stream. WS18 does not edit shared files.
export const WS18_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS18 industry preset slice from the package source entry point after the existing WS17 export.',
    before: "export * from './ws17-registry/index.mjs';\n",
    after:
      "export * from './ws17-registry/index.mjs';\nexport * from './ws18-industry/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS18 export and scoped CLI script without adding dependencies or workspaces.',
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
      '    "./ws18": "./src/ws18-industry/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws17": "node ./src/ws17-registry/cli.mjs",',
      '    "ws18": "node ./src/ws18-industry/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws18-industry/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS18_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws18-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws18-industry/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  demoCommand: 'node packages/site-spec/src/ws18-industry/demo.mjs',
  cliCommand: 'node packages/site-spec/src/ws18-industry/cli.mjs catalog'
});
