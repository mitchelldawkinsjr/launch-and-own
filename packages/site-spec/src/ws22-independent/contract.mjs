// WS22 independent integration review, performance evidence and release handoff
// contract (M4 hub #313, work thread #383).
//
// Reviews the live WS17-WS21 integration (registry, dependency loading,
// license/provenance, theme isolation, repeatability, deterministic output and
// fixture coverage), validates measured mobile performance evidence against
// recorded test conditions and builds a release handoff that never
// self-approves. Pure ESM: no Node built-ins, DOM globals or network calls.

export const WS22_SCHEMA = 'launch-and-own/ws22-independent';
export const WS22_VERSION = 1;
export const WS22_REVIEW_SCHEMA = 'launch-and-own/ws22-integration-review';
export const WS22_REVIEW_VERSION = 1;
export const WS22_PERFORMANCE_SCHEMA = 'launch-and-own/ws22-performance-report';
export const WS22_PERFORMANCE_VERSION = 1;
export const WS22_HANDOFF_SCHEMA = 'launch-and-own/ws22-release-handoff';
export const WS22_HANDOFF_VERSION = 1;
export const WS22_VALIDATION_SCHEMA = 'launch-and-own/ws22-validation';
export const WS22_VALIDATION_VERSION = 1;
export const WS22_CI_SCHEMA = 'launch-and-own/ws22-ci-report';
export const WS22_CI_VERSION = 1;
export const WS22_CLI_SCHEMA = 'launch-and-own/ws22-cli';
export const WS22_CLI_VERSION = 1;
export const WS22_NOTICE =
  'WS22 evidence is an offline, read-only integration review, loopback performance measurement and release handoff for the bundled M4 demos. It is not owner release approval, deployment, live-service acceptance, accessibility certification or a production performance guarantee.';

export const WS22_HANDOFF_NOTICE =
  'WS22 release handoff records an independent integration review and measured loopback performance for the bundled offline demos. Owner release approval, deployment and live-service acceptance remain separate and are not granted by this handoff.';

export const WS22_REVIEWER = Object.freeze({
  identity: 'ws22-independent-integration-reviewer (automated read-only gate)',
  independent: true,
  role: 'independent-integration-reviewer',
  capabilities: Object.freeze([
    'registry-audit',
    'dependency-audit',
    'license-provenance-audit',
    'theme-isolation-audit',
    'repeatability-audit',
    'deterministic-output-audit',
    'fixture-coverage-audit',
    'performance-evidence-validation'
  ]),
  scope:
    'Read-only integration review of the live WS10/WS17-WS21 sources, snapshots and evidence. It never edits production files and never records owner approval on the owner\'s behalf.'
});

export const WS22_REVIEW_AREAS = Object.freeze([
  Object.freeze({
    id: 'registry',
    title: 'Registry consistency and machine-readable catalog',
    requirement:
      'The reconciled 35-variant / 18-family WS17 registry, the WS20 catalog/registry fixture, snapshots and the frozen 14-variant default registry stay consistent and machine-readable.'
  }),
  Object.freeze({
    id: 'dependencyLoading',
    title: 'Dependency loading, purity and boundary review',
    requirement:
      'Package manifests add no runtime dependencies or workspaces; core modules load without Node built-ins, DOM globals, dynamic imports or network calls; live sibling imports resolve and bundled specs validate through the real entry points.'
  }),
  Object.freeze({
    id: 'licenseProvenance',
    title: 'License, asset rights and provenance review',
    requirement:
      'WS10 license/lockfile/vendor checks pass, demo media is owned CSS-only artwork with matching provenance digests, demo data is fictional and reserved .example email/domains are used with no unsupported licensing claims.'
  }),
  Object.freeze({
    id: 'themeIsolation',
    title: 'Theme and scope isolation review',
    requirement:
      'Every composed page and isolated module preview keeps CSS tokens and selectors confined to derived lo-<12 hex> scopes, site scopes never collide across the six examples, and brand overrides stay local without mutating the default preview.'
  }),
  Object.freeze({
    id: 'repeatability',
    title: 'Repeatability review',
    requirement:
      'Repeated composition of the preview and each bundled site/spec yields identical digests and files, and composing an edited spec never mutates shared registries or later bundled output.'
  }),
  Object.freeze({
    id: 'deterministicOutput',
    title: 'Deterministic output review',
    requirement:
      'The exact WS20 preview bundle validates with recomputed file digests, byte counts, pinned config/catalog/registry digests and snapshot files that match live output, with no volatile or executable values.'
  }),
  Object.freeze({
    id: 'fixtureCoverage',
    title: 'Fixture coverage review',
    requirement:
      'All four editable industry fixtures, both multi-page/single-page fixtures and every WS17 fixture case validate; the four industry demos are distinct, cover all 35 variants, and exercise reuse, generated routes and reserved demo data.'
  }),
  Object.freeze({
    id: 'visualAccessibilityGate',
    title: 'WS21 visual and accessibility acceptance gate',
    requirement:
      'The committed WS21 browser report, independent visual review and acceptance gate validate against the live measured catalog revision and matrix digest with an exact accepted revision.'
  }),
  Object.freeze({
    id: 'performance',
    title: 'Measured mobile performance evidence',
    requirement:
      'Committed performance evidence matches the recorded mobile Lighthouse conditions and live page digests, recomputes pass/exception states from measured values, and records exceptions rather than claiming unmeasured metrics.'
  })
]);

export const WS22_REVIEW_AREA_IDS = Object.freeze(WS22_REVIEW_AREAS.map(area => area.id));

// Representative landing pages: the six bundled home pages across the four
// industry demos plus the multi-page and single-page examples.
export const WS22_REPRESENTATIVE_LANDING_PAGES = Object.freeze([
  Object.freeze({ id: 'industry-nonprofit:index', siteId: 'industry-nonprofit', pageId: 'index', urlPath: '/' }),
  Object.freeze({ id: 'industry-home-services:index', siteId: 'industry-home-services', pageId: 'index', urlPath: '/' }),
  Object.freeze({ id: 'industry-wellness-creator:index', siteId: 'industry-wellness-creator', pageId: 'index', urlPath: '/' }),
  Object.freeze({ id: 'industry-professional-services:index', siteId: 'industry-professional-services', pageId: 'index', urlPath: '/' }),
  Object.freeze({ id: 'site-multi-page-fieldnote:home', siteId: 'site-multi-page-fieldnote', pageId: 'home', urlPath: '/' }),
  Object.freeze({ id: 'site-single-page-signal:home', siteId: 'site-single-page-signal', pageId: 'home', urlPath: '/' })
]);

export const WS22_PERFORMANCE_TARGETS = Object.freeze({
  tool: 'Lighthouse mobile',
  lighthousePerformanceMin: 90,
  lcpMsMax: 2500,
  clsMax: 0.1,
  formFactor: 'mobile',
  representativePageIds: Object.freeze(WS22_REPRESENTATIVE_LANDING_PAGES.map(page => page.id)),
  statement:
    'Targets are mobile Lighthouse performance >= 90, LCP <= 2500 ms and CLS <= 0.1 on the six representative landing pages under the recorded mobile simulated-throttling test conditions. Unmeasured metrics are recorded as exceptions and are never reported as passes.'
});

export const WS22_PERFORMANCE_CONDITIONS_POLICY = Object.freeze({
  tool: 'lighthouse',
  lighthouseVersion: '13.9.1',
  formFactor: 'mobile',
  screenEmulation: Object.freeze({
    mobile: true,
    width: 412,
    height: 823,
    deviceScaleFactor: 1.75
  }),
  throttlingMethod: 'simulate',
  throttling: Object.freeze({
    rttMs: 150,
    throughputKbps: 1638.4,
    cpuSlowdownMultiplier: 4
  }),
  runsPerPage: 1,
  server: Object.freeze({
    host: '127.0.0.1',
    protocol: 'http',
    cacheControl: 'no-store',
    staticPreview: true,
    loopbackOnly: true
  })
});

export const WS22_LIMITS = Object.freeze({
  maxNoteChars: 600,
  maxCommandOutputChars: 4000,
  maxMessageChars: 500,
  maxPages: 12,
  maxRunsPerPage: 3
});

export const WS22_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS22 independent review, performance validation and handoff slice from the package source entry point after the existing WS21 export.',
    before: ['export *', 'from', "'./ws21-run/index.mjs';"].join(' ') + '\n',
    after: [
      ['export *', 'from', "'./ws21-run/index.mjs';"].join(' '),
      ['export *', 'from', "'./ws22-independent/index.mjs';"].join(' '),
      ''
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS22 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws21": "./src/ws21-run/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws21": "node ./src/ws21-run/cli.mjs"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws21": "./src/ws21-run/index.mjs",',
      '    "./ws22": "./src/ws22-independent/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws21": "node ./src/ws21-run/cli.mjs",',
      '    "ws22": "node ./src/ws22-independent/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws22-independent/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS22_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws22-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws10-independent@1',
    'ws17-registry@1',
    'ws18-industry@1',
    'ws19-multi@1',
    'ws20-local@1',
    'ws21-run@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./repository.mjs', './cli.mjs', './run-checks.mjs']),
  performanceMeasurementCommand:
    'node packages/site-spec/test/ws22-independent/performance-qa.mjs [--evidence-dir <dir>] [--runs <1-3>]',
  performanceTool:
    'Lighthouse 13.9.1 via ephemeral npx (not a package dependency) driving the locally cached Playwright Chromium on a loopback-only static server.',
  secondPublishingStack: false
});

export const WS22_CONTRACT = Object.freeze({
  schema: WS22_SCHEMA,
  version: WS22_VERSION,
  status: 'implemented-offline-independent-review',
  requirement:
    'Independent integration review of registry, dependency loading, license/provenance, theme isolation, repeatability, deterministic output and fixture coverage. Measure performance under recorded test conditions; target mobile Lighthouse >=90, LCP <=2.5s and CLS <=0.1 on representative landing pages, record exceptions rather than claim unmeasured metrics. Document release handoff.',
  notice: WS22_NOTICE,
  areas: WS22_REVIEW_AREAS,
  representativeLandingPages: WS22_REPRESENTATIVE_LANDING_PAGES,
  performanceTargets: WS22_PERFORMANCE_TARGETS,
  performanceConditionsPolicy: WS22_PERFORMANCE_CONDITIONS_POLICY,
  boundaries: Object.freeze({
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws22-independent/**',
      'packages/site-spec/test/ws22-independent/**'
    ]),
    sharedFilesEdited: false,
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false,
    providerCalls: Object.freeze([]),
    networkRequiredForReview: false,
    paidServices: Object.freeze([]),
    liveServices: Object.freeze([]),
    arbitraryExecutableContent: false,
    secondPublishingStack: false,
    releaseHandoffSelfApproves: false,
    reuse:
      'Reuses live WS2/WS3/WS4/WS5/WS6/WS10/WS17/WS18/WS19/WS20/WS21 modules, fixtures, snapshots and evidence by reference without copying templates or mutating shared registries.'
  })
});

export const WS22_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws22-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws22-independent/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  reviewCommand: 'node packages/site-spec/src/ws22-independent/cli.mjs review',
  verifyCommand: 'node packages/site-spec/src/ws22-independent/cli.mjs verify',
  gateCommand: 'node packages/site-spec/src/ws22-independent/cli.mjs gate',
  handoffCommand: 'node packages/site-spec/src/ws22-independent/cli.mjs handoff --out <dir>',
  performanceCommand:
    'node packages/site-spec/test/ws22-independent/performance-qa.mjs',
  ciCommand: 'node packages/site-spec/src/ws22-independent/cli.mjs ci'
});
