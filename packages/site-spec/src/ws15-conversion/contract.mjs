// WS15 conversion variant contract (M3 hub #313, work thread #359).
//
// Defines the four original conversion variants, their accessible controls,
// approved-adapter contact policy and validated fixture formats. Pure ESM: no
// Node built-ins, DOM globals, network or provider calls.

export const WS15_SCHEMA = 'launch-and-own/ws15-conversion';
export const WS15_VERSION = 1;
export const WS15_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws15-module-variants';
export const WS15_MODULE_VARIANTS_VERSION = 1;
export const WS15_MODULE_FIXTURES_SCHEMA = 'launch-and-own/ws15-module-fixtures';
export const WS15_MODULE_FIXTURES_VERSION = 1;
export const WS15_COMPOSITION_SCHEMA = 'launch-and-own/ws15-static-composition';
export const WS15_COMPOSITION_VERSION = 1;
export const WS15_RENDER_RESULT_SCHEMA = 'launch-and-own/ws15-render-result';
export const WS15_RENDER_RESULT_VERSION = 1;
export const WS15_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/ws15-design-export';
export const WS15_EXPORT_MANIFEST_VERSION = 1;
export const WS15_CATALOG_SCHEMA = 'launch-and-own/ws15-catalog';
export const WS15_CATALOG_VERSION = 1;
export const WS15_CLI_SCHEMA = 'launch-and-own/ws15-cli';
export const WS15_CLI_VERSION = 1;
export const WS15_DEPENDENCY_PLAN_SCHEMA = 'launch-and-own/ws15-dependency-plan';
export const WS15_DEPENDENCY_PLAN_VERSION = 1;
export const WS15_EXPORT_NOTICE = 'This WS15 static export manifest is not an approval or deployed website.';

export const WS15_MODULE_IDS = Object.freeze([
  'testimonials.carousel',
  'cta.split',
  'pricing.plan-grid',
  'contact.split-form'
]);

export const WS15_VARIANT_NOTES = Object.freeze({
  'testimonials.carousel': Object.freeze({
    family: 'testimonials',
    variant: 'carousel',
    role: 'Manual testimonial carousel with a visible quote track, slide-jump links and previous/next controls.',
    accessibleControls:
      'Native anchor links target deterministic quote fragment ids inside the same page; every control keeps the WS4 focus-visible ring and 44px touch target; all quotes remain readable without script and no autoplay or fake pause control is emitted.',
    fallback: 'At least one complete validated quote and attribution is required; no testimonial is fabricated.'
  }),
  'cta.split': Object.freeze({
    family: 'cta',
    variant: 'split',
    role: 'Two-column call-to-action band with copy and one validated destination action panel.',
    accessibleControls:
      'Section h2 copy, a single lo-action link built only from the validated contact destination with focus-visible ring and 44px target; the action is omitted when no validated destination exists.',
    fallback: 'When contactEmail and contact routes are unavailable the action panel and link are omitted rather than invented.'
  }),
  'pricing.plan-grid': Object.freeze({
    family: 'pricing',
    variant: 'plan-grid',
    role: 'Responsive plan grid displaying validated price, billing period, features, terms and optional destination action verbatim.',
    accessibleControls:
      'Section h2 and card h3 names, feature list semantics, visible terms in every card, text-based featured marker instead of color alone, focus-visible actions and 44px touch targets.',
    fallback: 'Every plan requires price, billingPeriod, terms and at least one feature; optional actions are omitted when no validated contact destination exists.'
  }),
  'contact.split-form': Object.freeze({
    family: 'contact',
    variant: 'split-form',
    role: 'Split contact panel that renders a form only through a declared approved contact adapter validated by the frozen contactForm contract.',
    accessibleControls:
      'Visible form labels and required markers when an approved adapter is supplied; otherwise a visible unavailable notice with role="status" and optionally a validated contactEmail mailto link or safe contact-on-request placeholder. No fake success message is rendered.',
    fallback: 'Without an approved adapter the panel visibly states the online form is unavailable; contactEmail mailto uses only the validated spec address, otherwise a placeholder is shown.'
  })
});

export const WS15_CONTACT_ADAPTER_POLICY = Object.freeze({
  adapterContract: 'ws3 validateContactFormAttachment: exact { workerUrl, sitekey } fields; workerUrl https://<label>.<label>.workers.dev; Turnstile sitekey 8-64 letters/digits/_/-',
  declaration: 'The adapter is supplied explicitly as the composition/validation contactForm option; it is never inferred from module props, URLs in copy or callbacks.',
  withoutAdapter:
    'contact.split-form renders a visible role="status" unavailable notice, no form, no action, no hidden input and no success text; it optionally offers a mailto link only for the validated spec contactEmail or the contact-on-request placeholder.',
  withAdapter:
    'contact.split-form renders one POST form with labels, required fields, the approved workerUrl + /submit action, matching Turnstile sitekey, one exact Turnstile script and the CSP form-action update; success feedback is never pre-rendered.',
  refusal:
    'Malformed, extra-field, callback-bearing or unapproved adapters are refused by validation without invoking members.'
});

export const WS15_ACCESSIBILITY_CONTRACT = Object.freeze({
  landmarks: 'Pages composed through WS15 keep one header, one main and one footer landmark plus the skip link to #main.',
  headings: 'One h1 per page; module headings use h2; plan names and contact business name use h3.',
  keyboard:
    'Carousel controls are native anchor links with visible :focus-visible rings and >=44px touch targets; form controls use visible labels and native keyboard focus; no script-only controls, tabindex tricks or mouse-only handlers.',
  touchTargets: 'Actions and form controls keep the WS4 density.touchTarget (>=44px) minimum at every breakpoint.',
  reducedMotion:
    'The carousel track collapses to a plain vertical list under prefers-reduced-motion; nothing autoplays, loops on a timer or forces scrolling, and no fake pause control is emitted.',
  noHiddenContent: 'Every quote, price, billing period, feature and terms string remains visible text in the DOM without JavaScript.',
  noFakeSuccess: 'contact.split-form never pre-renders success text, a fake submitted state or a hidden form action.',
  noRemoteAssets: 'No img, picture, src, url() or remote request is added; the only remote script is the exact Turnstile tag authorized by a validated contactForm adapter.'
});

export const WS15_CONTRACT = Object.freeze({
  schema: WS15_SCHEMA,
  version: WS15_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Implement testimonials.carousel, cta.split, pricing.plan-grid and contact.split-form with keyboard-accessible controls, no forced motion, validated pricing/terms display and approved-adapter-only contact submission.',
  specVersion: 2,
  variants: Object.freeze(WS15_MODULE_IDS.map(id => Object.freeze({
    id,
    ...WS15_VARIANT_NOTES[id]
  }))),
  registry: Object.freeze({
    id: 'launch-and-own/default-registry+ws15',
    extension: 'extendModuleRegistry(DEFAULT_MODULE_REGISTRY, WS15_MODULE_DESCRIPTORS)',
    selectedOnly: 'The four variants are accepted only by the explicitly extended WS15 registry; DEFAULT_MODULE_REGISTRY is unchanged and refuses them as unknown_module_id.'
  }),
  props: Object.freeze({
    placement: 'module entry { id, page?, props? }; module-level props are closed typed objects validated by WS5 validateSchemaValue against the registered descriptor schema.',
    builtins: 'Module-level props are refused for the 14 frozen WS2/WS3 variants; built-in props continue to derive only from the closed spec fields.',
    existingSpecBindings: 'cta.split and pricing.plan-grid bind optional contactEmail; contact.split-form binds name/contactEmail; renderers read the validated normalized spec and never accept extra spec keys.'
  }),
  contactAdapter: WS15_CONTACT_ADAPTER_POLICY,
  composition: Object.freeze({
    target: 'Deterministic offline static HTML bundles using the WS4 design system, WS5 validation/link rules, WS6 shell/renderers/metadata/SEO helpers and WS3 HTML/CSS safety validators.',
    boundary:
      'Frozen WS3 design manifest and WS6 validateForComposition currently reject module ids outside the 14 frozen variants (module_not_in_render_contract). WS15 therefore provides its own pure composition adapter and WS15-schema render/export records without editing shared files.',
    determinism: 'Same spec + scopeKey + contactForm + origin + renderer registry produces byte-identical pages, manifest and SEO files.',
    noScopeKeyLeak: 'The opaque scopeKey is used only to derive instance IDs and is never emitted in HTML, CSS, manifests, errors or SEO.'
  }),
  fixtures: Object.freeze({
    moduleFixtureSchema: WS15_MODULE_FIXTURES_SCHEMA,
    moduleFixtureVersion: WS15_MODULE_FIXTURES_VERSION,
    siteFixtures: Object.freeze([
      'packages/site-spec/test/ws15-conversion/fixtures/site-spec-ws15.fieldnote.json',
      'packages/site-spec/test/ws15-conversion/fixtures/site-spec-ws15.signal.json'
    ]),
    moduleFixtures: 'packages/site-spec/test/ws15-conversion/fixtures/module-fixtures.json',
    contactFormFixture: 'packages/site-spec/test/ws15-conversion/fixtures/contact-form.json'
  }),
  assets: Object.freeze({
    pipeline: 'disabled-pending-asset-contract',
    assetPipeline: 'disabled-pending-asset-contract',
    enabled: false,
    status: 'disabled-pending-asset-contract',
    externalRequests: Object.freeze([]),
    fileAssets: Object.freeze([]),
    mediaStrategy: 'none for the four WS15 variants; CSS-only local frames remain owned by WS4/WS6'
  }),
  accessibility: WS15_ACCESSIBILITY_CONTRACT,
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ws7Independent: true,
    ws8Independent: true,
    wiringOwner: 'wiring stream links the slice; WS15 owns only packages/site-spec/src/ws15-conversion/** and packages/site-spec/test/ws15-conversion/**',
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false
  })
});

export const WS15_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws15-dependencies',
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
  ws7Coupled: false,
  ws8Coupled: false,
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)'
});

// Exact proposals for the wiring stream. WS15 does not edit shared files.
export const WS15_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS15 pure conversion variant slice from the package source entry point.',
    before: "export * from './ws10-independent/index.mjs';\n",
    after: "export * from './ws10-independent/index.mjs';\nexport * from './ws15-conversion/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS15 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws10": "./src/ws10-independent/index.mjs"',
      '  },'
    ].join('\n'),
    after: [
      '    "./ws10": "./src/ws10-independent/index.mjs",',
      '    "./ws15": "./src/ws15-conversion/index.mjs"',
      '  },'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Add the WS15 CLI script alias after the existing ws10 script.',
    before: '    "ws10": "node ./src/ws10-independent/cli.mjs"\n  }',
    after: '    "ws10": "node ./src/ws10-independent/cli.mjs",\n    "ws15": "node ./src/ws15-conversion/cli.mjs"\n  }'
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job already runs npm test (node --test) in packages/site-spec, so test/ws15-conversion/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS15_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws15-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws15-conversion/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The site-spec CI job runs the package test suite; WS15 tests under test/ws15-conversion are discovered without workflow, package-dependency or root-script changes.'
});
