// WS9 composition contract (M2 hub #313, work thread #335).
//
// Composes the ten original WS7 + WS8 variants into original nonprofit and
// home-services proof sites. Supports reordered, omitted and repeated content
// instances with explicit brand changes (WS4 branding overrides), while keeping
// the frozen WS2/WS3 safety, WS4 design-system, WS5 validator helpers and WS6
// metadata/SEO contracts. Pure ESM: no Node built-ins, DOM globals, network or
// provider calls.

export const WS9_SCHEMA = 'launch-and-own/ws9-compose';
export const WS9_VERSION = 1;
export const WS9_VALIDATION_SCHEMA = 'launch-and-own/ws9-validation';
export const WS9_VALIDATION_VERSION = 1;
export const WS9_COMPOSITION_SCHEMA = 'launch-and-own/ws9-static-composition';
export const WS9_COMPOSITION_VERSION = 1;
export const WS9_RENDER_RESULT_SCHEMA = 'launch-and-own/ws9-render-result';
export const WS9_RENDER_RESULT_VERSION = 1;
export const WS9_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/ws9-design-export';
export const WS9_EXPORT_MANIFEST_VERSION = 1;
export const WS9_CATALOG_SCHEMA = 'launch-and-own/ws9-catalog';
export const WS9_CATALOG_VERSION = 1;
export const WS9_MODULE_EXAMPLES_SCHEMA = 'launch-and-own/ws9-module-examples';
export const WS9_MODULE_EXAMPLES_VERSION = 1;
export const WS9_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws9-module-variants';
export const WS9_MODULE_VARIANTS_VERSION = 1;
export const WS9_CLI_SCHEMA = 'launch-and-own/ws9-cli';
export const WS9_CLI_VERSION = 1;
export const WS9_EXPORT_NOTICE = 'This WS9 proof-site export manifest is not an approval or a deployed website.';
export const WS9_PREVIEW_NOTICE = 'This is an offline WS9 proof-site preview, not an approved or deployed website.';
export const WS9_BUILD_NOTICE = 'WS9 static proof-site build output is not an approval or a deployed website.';

// Exactly the ten original variants from WS7 (shell/content) and WS8 (content).
// No frozen base variants, no contact form, no arbitrary module registry.
export const WS9_SUPPORTED_MODULE_IDS = Object.freeze([
  'navigation.classic',
  'footer.simple',
  'hero.split',
  'about.split-story',
  'services.icon-grid',
  'cta.banner',
  'faq.accordion',
  'testimonials.quote-grid',
  'gallery.grid',
  'contact.contact-details'
]);

export const WS9_SUPPORTED_MODULE_SET = new Set(WS9_SUPPORTED_MODULE_IDS);

export const WS9_LIMITS = Object.freeze({
  maxModulesPerSpec: 40,
  maxContentModulesPerPage: 12,
  maxHeroPerPage: 1,
  maxContactPerPage: 1
});

export const WS9_VIEWPORTS = Object.freeze([
  Object.freeze({ id: 'mobile', width: 375, height: 900 }),
  Object.freeze({ id: 'tablet', width: 768, height: 1024 }),
  Object.freeze({ id: 'desktop', width: 1440, height: 1000 })
]);

export const WS9_BREAKPOINTS = Object.freeze({
  narrowMaxPx: 640,
  mediumMinPx: 720,
  wideMinPx: 1024
});

export const WS9_COMPOSITION_RULES = Object.freeze({
  moduleScope:
    'Only the ten original WS7/WS8 variants may compose: navigation.classic, footer.simple, hero.split, about.split-story, services.icon-grid, cta.banner, faq.accordion, testimonials.quote-grid, gallery.grid and contact.contact-details. Frozen base WS2/WS3 variants and arbitrary module ids are refused.',
  reorder:
    'Content modules may appear in any order per page subject to hero-first, contact-last and CTA-between placement. Non-hero/non-contact modules may switch order across pages and proof sites.',
  omit:
    'Any content module may be omitted. Proof sites omit testimonials.quote-grid and contactEmail so no fabricated testimonial or contact detail is rendered.',
  repeat:
    'Non-hero, non-contact content modules may be repeated on a page and across pages. Each instance gets a sequential slot (for example index:01, index:02) and a distinct deterministic WS2 instance id. Optional module key values must be unique across the spec.',
  shell:
    'Exactly one header shell (navigation.classic) first and one footer shell (footer.simple) last.',
  perPage:
    'At most one hero.split per page (one h1) and it must be the first content module; at most one contact.contact-details and it must be last. cta.banner follows a hero when present and precedes contact when present.',
  brand:
    'Brand changes use the validated spec name/tagline/about/services plus explicit WS4 preset, colorMode, density and branding overrides (name, accent, accentForeground, focusRing). Branding overrides must keep every WCAG 2.2 AA contrast pair passing.',
  contentSafety:
    'All fields and WS8 module props pass WS5 typed-schema/WS3 safe-text validation; no markup, scripts, raw HTML, CSS injection, external URLs or secrets are accepted.',
  noFabricatedSocialProof:
    'Proof fixtures omit testimonials.quote-grid and contactEmail; contact.contact-details renders the safe "Contact details are available on request." placeholder and never invents email, phone or address data.'
});

export const WS9_ACCESSIBILITY_CONTRACT = Object.freeze({
  widths: Object.freeze(WS9_VIEWPORTS.map(entry => entry.width)),
  landmarks: 'Every page keeps one header landmark, one main landmark, one footer landmark and a skip link to #main.',
  headings: 'Exactly one h1 per page; WS7 hero.split provides it on index pages, otherwise the shell provides a page heading.',
  keyboard:
    'All interactions are native anchors and details/summary disclosures with :focus-visible rings using focus.ring and >=44px touch targets. No script, tabindex trap or hover-only control is emitted.',
  reducedMotion:
    'The shared scoped stylesheet includes @media (prefers-reduced-motion: reduce) rules forcing 0ms/linear transitions and removing transforms.',
  noOverflow:
    'Mobile-first fluid layout with min-width: 0, wrapping, and media queries at 640px/720px/1024px keeps document scrollWidth within the 375/768/1440 viewports.',
  noBrowserErrors:
    'Pages are self-contained static HTML with inline scoped CSS, no images, scripts or remote requests; browser evidence asserts zero console errors, zero page errors, zero failed requests and zero external requests.',
  noPlaceholderContactOrTestimonials:
    'Proof sites contain no mailto:/tel: links, no email addresses, no phone numbers, no street addresses and no testimonial quotes or attributions.',
  screenshotEvidence: 'Evidence PNG screenshots are captured at 375, 768 and 1440 widths for every emitted proof page.'
});

export const WS9_PROOF_POLICY = Object.freeze({
  originalProofSites: Object.freeze(['nonprofit', 'home-services']),
  omittedInProofs: Object.freeze(['testimonials.quote-grid']),
  contactEmailInProofs: null,
  forbiddenProofFields: Object.freeze(['phone', 'address']),
  safeContactFallback: 'Contact details are available on request.',
  noFabricatedTestimonials: true,
  requiredSharedComponents: Object.freeze([
    'navigation.classic',
    'footer.simple',
    'hero.split',
    'about.split-story',
    'services.icon-grid',
    'cta.banner',
    'faq.accordion',
    'gallery.grid',
    'contact.contact-details'
  ])
});

export const WS9_CONTRACT = Object.freeze({
  schema: WS9_SCHEMA,
  version: WS9_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Compose original nonprofit and home-services proof sites using the same WS7/WS8 components with reordered, omitted and repeated instances and brand changes; test 375/768/1440 widths for no overflow or browser errors, keyboard/reduced motion, no fake contact or testimonials, screenshot evidence, clean static build; generate module examples and document the contract.',
  componentLibraries: Object.freeze(['ws7-implement@1', 'ws8-implement@1']),
  supportedModuleIds: WS9_SUPPORTED_MODULE_IDS,
  supportedModuleCount: WS9_SUPPORTED_MODULE_IDS.length,
  companionFrozenVariants: Object.freeze({
    ws7: Object.freeze(['navigation.classic', 'footer.simple', 'hero.split', 'about.split-story', 'services.icon-grid']),
    ws8: Object.freeze(['cta.banner', 'faq.accordion', 'testimonials.quote-grid', 'gallery.grid', 'contact.contact-details'])
  }),
  compositionRules: WS9_COMPOSITION_RULES,
  accessibility: WS9_ACCESSIBILITY_CONTRACT,
  proofPolicy: WS9_PROOF_POLICY,
  fixtures: Object.freeze({
    nonprofitProof: 'fixtures/proof-nonprofit.json',
    homeServicesProof: 'fixtures/proof-home-services.json',
    moduleExamples: 'fixtures/module-examples.json'
  }),
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws9-compose/**',
      'packages/site-spec/test/ws9-compose/**'
    ]),
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false,
    providerCalls: Object.freeze([]),
    networkRequired: false,
    secondPublishingStack: false,
    reuse: 'Reuses WS7/WS8 descriptors, renderers and styles, WS4 design system, WS5 typed schema/instance/link helpers, WS6 metadata/SEO/local assets and WS2/WS3 safety validators.'
  }),
  notice: 'WS9 proof sites are offline static output only; they are not approvals, deployments or customer websites.'
});

export const WS9_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws9-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./cli.mjs', './demo.mjs', './browser-evidence.mjs']),
  networkRequiredForRendering: false,
  assetPipeline: 'disabled-pending-asset-contract',
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)',
  publicationBoundary:
    'Offline static proof-site composition only; no route, Worker import, Wrangler key, binding, migration, provider call, release-matrix or production change.'
});

// Exact minimal proposal for the wiring stream. WS9 edits no shared file.
export const WS9_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS9 pure composition slice from the package source entry point after the existing router exports.',
    before: "export * from './router.mjs';\n",
    after: "export * from './router.mjs';\nexport * from './ws9-compose/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS9 export and scoped CLI/demo scripts without adding dependencies or workspaces.',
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
      '    "./ws9": "./src/ws9-compose/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws9": "node ./src/ws9-compose/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs npm test (node --test) in packages/site-spec, so test/ws9-compose/*.test.mjs and fixtures are discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS9_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws9-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws9-compose/*.test.mjs',
  ciEditRequired: false,
  browserEvidenceCommand: 'node packages/site-spec/src/ws9-compose/browser-evidence.mjs',
  rootTestNote:
    'The existing site-spec CI job runs the package test suite without an install step; WS9 Node tests need no Playwright. Browser evidence is a separate opt-in command run where the repository Playwright devDependency is installed.'
});
