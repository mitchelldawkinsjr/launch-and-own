// WS29 integration QA contract (M6 hub #313).
//
// Pure data/constants. No Node built-ins, filesystem writes, network calls,
// provider bindings, publication actions or deployment live in this file.
// WS29 proves the live M4/M5 integration surfaces end to end: four vertical
// industry presets, one-page/multi-page routes, repeated modules, links,
// scoped CSS, responsive/keyboard markup, preview/export SHA manifest
// integrity, a clean-environment standalone build, malformed
// config/asset/zip/URL and stale-approval refusals, and that nothing claims a
// functional unauthenticated checkout or form send.

export const WS29_SCHEMA = 'launch-and-own/ws29-integration';
export const WS29_VERSION = 1;
export const WS29_REPORT_SCHEMA = 'launch-and-own/ws29-integration-report';
export const WS29_REPORT_VERSION = 1;
export const WS29_GROUP_SCHEMA = 'launch-and-own/ws29-integration-group';
export const WS29_GROUP_VERSION = 1;
export const WS29_CASE_SCHEMA = 'launch-and-own/ws29-integration-case';
export const WS29_CASE_VERSION = 1;
export const WS29_CLI_SCHEMA = 'launch-and-own/ws29-cli';
export const WS29_CLI_VERSION = 1;

export const WS29_NOTICE =
  'WS29 is an offline integration QA harness over the existing offline-only WS18/WS19/WS23-WS28 surfaces. It composes the four vertical presets and one-page/multi-page routes, compares deterministic preview/export SHA manifests, runs a minimal-environment standalone build in a temp directory, probes malformed config/asset/zip/URL and stale-approval refusals, and verifies no functional unauthenticated checkout or form-send claim. It performs no deployment, publication, provider call, form send or owner acceptance.';

export const WS29_APPROVED_SCOPE = 'ws24/v1:offline-ws6-static-only';

export const WS29_SCOPE = Object.freeze({
  milestone: 'M6 — Independent integration QA and release acceptance (no deployment)',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workstream: 'WS29 — integration coverage for vertical presets, routes, output integrity and backwards compatibility',
  approvedScope: WS29_APPROVED_SCOPE,
  implementationStatus: 'implemented-offline-integration-qa-slice',
  productionWired: false,
  productionSideEffects: false,
  deploymentImplemented: false,
  publicationImplemented: false,
  providerCalls: false,
  ownerAcceptanceRecorded: false
});

export const WS29_GROUP_IDS = Object.freeze([
  'vertical-presets',
  'route-layouts',
  'repeated-modules',
  'links',
  'scoped-css',
  'responsive-keyboard-a11y',
  'preview-export-manifests',
  'clean-environment-build',
  'malformed-config',
  'malformed-asset',
  'malformed-zip',
  'malformed-url',
  'stale-approval',
  'no-checkout-or-form-claims',
  'backwards-compatibility'
]);

// Expected vertical preset composition facts. Fixtures stay in WS18 and are
// imported by reference; these are the integration expectations WS29 proves.
export const WS29_VERTICAL_PRESETS = Object.freeze([
  Object.freeze({
    id: 'nonprofit',
    label: 'Nonprofit',
    fixture: 'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
    layout: 'single-page',
    preset: 'fieldnote',
    colorMode: 'light',
    density: 'comfortable',
    pageCount: 1,
    routePaths: Object.freeze(['public/index.html']),
    expectedRepeatedModules: Object.freeze([]),
    responsiveNav: false
  }),
  Object.freeze({
    id: 'home-services',
    label: 'Home services',
    fixture: 'packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json',
    layout: 'multi-page',
    preset: 'signal',
    colorMode: 'dark',
    density: 'compact',
    pageCount: 4,
    routePaths: Object.freeze([
      'public/index.html',
      'public/about/index.html',
      'public/services/index.html',
      'public/contact/index.html'
    ]),
    expectedRepeatedModules: Object.freeze([]),
    responsiveNav: true
  }),
  Object.freeze({
    id: 'wellness-creator',
    label: 'Wellness / creator',
    fixture: 'packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json',
    layout: 'multi-page',
    preset: 'fieldnote',
    colorMode: 'dark',
    density: 'comfortable',
    pageCount: 4,
    routePaths: Object.freeze([
      'public/index.html',
      'public/about/index.html',
      'public/services/index.html',
      'public/contact/index.html'
    ]),
    expectedRepeatedModules: Object.freeze([]),
    responsiveNav: true
  }),
  Object.freeze({
    id: 'professional-services',
    label: 'Professional services',
    fixture: 'packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json',
    layout: 'multi-page',
    preset: 'signal',
    colorMode: 'light',
    density: 'compact',
    pageCount: 4,
    routePaths: Object.freeze([
      'public/index.html',
      'public/about/index.html',
      'public/services/index.html',
      'public/contact/index.html'
    ]),
    expectedRepeatedModules: Object.freeze([
      Object.freeze({ moduleId: 'pricing.plan-grid', count: 2, scope: 'across-pages' }),
      Object.freeze({ moduleId: 'page-introduction.breadcrumb-banner', count: 2, scope: 'across-pages' })
    ]),
    responsiveNav: false
  })
]);

// A derived WS18 variant that repeats the same FAQ module twice on one page.
// Proves same-page module reuse allocates distinct deterministic instance IDs.
export const WS29_REPEATED_PRESET = Object.freeze({
  id: 'nonprofit-repeated',
  label: 'Nonprofit with repeated FAQ module',
  baseId: 'nonprofit',
  fixture: 'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
  layout: 'single-page',
  pageCount: 1,
  routePaths: Object.freeze(['public/index.html']),
  insertedModule: Object.freeze({
    id: 'faq.accordion',
    page: 'index',
    key: 'ws29-more-questions',
    props: Object.freeze({
      heading: 'More questions from the integration check',
      items: Object.freeze([
        Object.freeze({
          question: 'Is this a repeated module instance?',
          answer: 'Yes. This fictional demo repeats the same FAQ module with its own deterministic instance anchor.'
        })
      ])
    })
  }),
  expectedRepeatedModules: Object.freeze([
    Object.freeze({ moduleId: 'faq.accordion', count: 2, scope: 'same-page' })
  ])
});

export const WS29_ROUTE_FIXTURES = Object.freeze([
  Object.freeze({
    id: 'multi-page-fieldnote',
    fixture: 'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json',
    layout: 'multi-page',
    preset: 'fieldnote',
    colorMode: 'light',
    density: 'comfortable',
    pageCount: 9,
    fileCount: 11,
    routes: Object.freeze([
      '/',
      '/about/',
      '/services/',
      '/services/workshops/',
      '/services/custom-print/',
      '/contact/',
      '/blog/',
      '/blog/paper-notes/',
      '/blog/studio-rhythm/'
    ]),
    expectedRepeatedOnPage: Object.freeze([
      Object.freeze({ moduleId: 'faq.accordion', pageId: 'home', count: 2 })
    ]),
    expectedRepeatedAcrossPages: Object.freeze([
      Object.freeze({ moduleId: 'faq.accordion', pageCount: 2 }),
      Object.freeze({ moduleId: 'cta.split', pageCount: 3 }),
      Object.freeze({ moduleId: 'page-introduction.breadcrumb-banner', pageCount: 4 }),
      Object.freeze({ moduleId: 'ws19.collection-index', pageCount: 2 }),
      Object.freeze({ moduleId: 'cta.banner', pageCount: 2 })
    ]),
    expectedCollectionRoutes: 4,
    responsiveNav: false
  }),
  Object.freeze({
    id: 'single-page-signal',
    fixture: 'packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json',
    layout: 'single-page',
    preset: 'signal',
    colorMode: 'dark',
    density: 'compact',
    pageCount: 1,
    fileCount: 3,
    routes: Object.freeze(['/']),
    expectedRepeatedOnPage: Object.freeze([]),
    expectedRepeatedAcrossPages: Object.freeze([]),
    expectedCollectionRoutes: 0,
    responsiveNav: true
  })
]);

export const WS29_M5_FIXTURES = Object.freeze({
  host: 'packages/site-spec/src/ws27-standalone/fixtures/host.json',
  brief: 'packages/site-spec/src/ws25-approved/fixtures/sample-brief.json',
  contactConfig: 'packages/site-spec/src/ws28-contact/fixtures/sample-config.json',
  contactFields: 'packages/site-spec/src/ws28-contact/fixtures/sample-fields.json',
  contactDemoConfig: 'packages/site-spec/src/ws28-contact/fixtures/sample-demo-config.json'
});

export const WS29_LIMITS = Object.freeze({
  maxReportHtmlBytes: 512 * 1024,
  maxCleanBuildMs: 120000
});

export const WS29_ERROR_CODES = Object.freeze({
  invalidOptions: 'invalid_options',
  unknownOption: 'unknown_option',
  callbackNotAccepted: 'callback_not_accepted',
  unexpectedError: 'unexpected_error',
  cleanupFailed: 'cleanup_failed'
});

export const WS29_LIMITATIONS = Object.freeze([
  'Offline integration QA only: no deployment, publication, provider call, form send, Worker creation, Wrangler change or owner acceptance is performed or claimed.',
  'Real-browser Chromium/axe-core audits are not launched by this offline slice. Responsive, keyboard and accessibility markup/CSS contracts are asserted directly; keyboard and overflow behavior has an opt-in Chromium check (packages/site-spec/test/ws29-integration/browser.test.mjs --live); axe-core evidence remains in WS21.',
  'The clean-environment build runs the standalone source archive in a fresh temp directory with a minimal environment (PATH only) and checks byte equality; it is a local offline build evidence run, not a hosted CI rerun or an independent-customer acceptance.',
  'No import of an existing production Worker, D1 migration, Wrangler config, route or release-matrix surface is added; those remain owned by their existing contracts.'
]);

export const WS29_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws29-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws17-registry@1',
    'ws18-industry@1',
    'ws19-multi@1',
    'ws23-verify@1',
    'ws24-security@1',
    'ws25-approved@1',
    'ws26-deterministic@1',
    'ws27-standalone@1',
    'ws28-contact@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none; the clean-environment build uses the WS27 standalone source archive and its own Node build script in a temp directory',
  pureCoreNodeBuiltins: false,
  nodeOnlyAdapters: Object.freeze(['./runner.js', './cli.js']),
  networkRequired: false,
  centralServicesRequired: false,
  providerCalls: 'none',
  publicationActions: false,
  deploymentActions: false,
  routesChanged: false,
  hostedChanges: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false
});

export const WS29_CONTRACT = Object.freeze({
  schema: WS29_SCHEMA,
  version: WS29_VERSION,
  status: WS29_SCOPE.implementationStatus,
  approvedScope: WS29_APPROVED_SCOPE,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Integration coverage for 4 vertical presets, one-page/multi-page routes, precise output integrity and backwards compatibility; compare preview/export SHA manifests, build in clean environment, prove repeated modules, links, scoped CSS, responsive/keyboard a11y, malformed config/asset/zip/URL and stale approval failures; verify no claim of functional unauthenticated checkout or form sends.',
  notice: WS29_NOTICE,
  scope: WS29_SCOPE,
  groups: WS29_GROUP_IDS,
  verticalPresets: WS29_VERTICAL_PRESETS,
  repeatedPreset: WS29_REPEATED_PRESET,
  routeFixtures: WS29_ROUTE_FIXTURES,
  m5Fixtures: WS29_M5_FIXTURES,
  limits: WS29_LIMITS,
  errorCodes: WS29_ERROR_CODES,
  limitations: WS29_LIMITATIONS
});

// Proposed wiring patch for the wiring stream. WS29 edits no shared file.
export const WS29_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS29 integration QA slice after the existing WS28 export.',
    before: "export * from './ws28-contact/index.js';\n",
    after: "export * from './ws28-contact/index.js';\nexport * from './ws29-integration/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS29 export and scoped offline CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws28": "./src/ws28-contact/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws28": "node ./src/ws28-contact/cli.js"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws28": "./src/ws28-contact/index.js",',
      '    "./ws29": "./src/ws29-integration/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws28": "node ./src/ws28-contact/cli.js",',
      '    "ws29": "node ./src/ws29-integration/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Extend the proposed M5 .js ESM allowlist with ws29-integration without weakening unknown-import refusal.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws29-integration\\/[a-z0-9-]+\\.js|\\.\\.\\/ws29-integration\\/[a-z0-9-]+\\.js|'
  }),
  Object.freeze({
    file: 'docs/M6_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Record the WS29 integration QA entry, offline CLI usage, coverage matrix, evidence and verification commands.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m6-website-wiring-check.mjs',
    action: 'create',
    what: 'Guard the WS29 export/script wiring through the existing root tests/*-check.mjs npm test glob.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws29-integration/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS29_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws29-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws29-integration/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws29-integration/*.test.mjs',
    'node packages/site-spec/src/ws29-integration/cli.js run',
    'npm --prefix packages/site-spec test',
    'npm test'
  ])
});
