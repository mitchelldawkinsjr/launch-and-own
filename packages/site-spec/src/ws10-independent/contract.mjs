// WS10 independent integration review contract (M2 hub #313, work thread #336).
//
// Independent review of the M0 contracts and the original Launch & Own
// architecture before owner acceptance of the M2 proof sites at an exact
// commit. Defines reviewed check commands, license/dependency policy, proof
// site bindings, the owner acceptance record and the minimal wiring patch.
// Pure ESM: no Node built-ins, DOM globals, network or provider calls.

export const WS10_SCHEMA = 'launch-and-own/ws10-independent';
export const WS10_VERSION = 1;
export const WS10_REVIEW_REPORT_SCHEMA = 'launch-and-own/ws10-review-report';
export const WS10_REVIEW_REPORT_VERSION = 2;
export const WS10_CHECK_EVIDENCE_SCHEMA = 'launch-and-own/ws10-check-evidence';
export const WS10_CHECK_EVIDENCE_VERSION = 2;
export const WS10_PROOF_SCHEMA = 'launch-and-own/ws10-integration-proof';
export const WS10_PROOF_VERSION = 1;
export const WS10_OWNER_ACCEPTANCE_SCHEMA = 'launch-and-own/ws10-owner-acceptance';
export const WS10_OWNER_ACCEPTANCE_VERSION = 1;
export const WS10_CATALOG_SCHEMA = 'launch-and-own/ws10-catalog';
export const WS10_CATALOG_VERSION = 1;
export const WS10_CLI_SCHEMA = 'launch-and-own/ws10-cli';
export const WS10_CLI_VERSION = 1;
export const WS10_DEMO_SCHEMA = 'launch-and-own/ws10-demo';
export const WS10_DEMO_VERSION = 1;

export const WS10_HUB_ISSUE = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
export const WS10_WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/336';
export const WS10_REPOSITORY = 'mitchelldawkinsjr/launch-and-own';
export const WS10_REVIEW_DATE = '2026-12-30';
export const WS10_PROOF_NOTICE =
  'This WS10 integration proof records an offline independent review only; it is not owner acceptance, publication or live-service acceptance.';
export const WS10_ACCEPTANCE_NOTICE =
  'WS10 owner acceptance verifies the exact reviewed commit and proof digest only; it is not deployment or live-service acceptance.';

// The owner acceptance gate is deliberately separate from the automated review
// proof. The automated proof can only reach ready-for-owner-acceptance; an
// owner records a separate approval bound to the exact commit and proof digest.
export const WS10_OWNER_ACCEPTANCE_CONTRACT = Object.freeze({
  schema: WS10_OWNER_ACCEPTANCE_SCHEMA,
  version: WS10_OWNER_ACCEPTANCE_VERSION,
  decisions: Object.freeze(['approved', 'changes-requested', 'rejected']),
  requiredRecordFields: Object.freeze([
    'schema',
    'version',
    'notice',
    'reviewer',
    'role',
    'decision',
    'recordedAt',
    'commit',
    'proofDigest',
    'notes'
  ]),
  ownerGate:
    'Only decision "approved", a real owner reviewer/role, a YYYY-MM-DD date and exact matching commit and proofDigest pass. ' +
    'The automated slice never creates an approval record on the owner\'s behalf.',
  callbackPolicy: 'Verification accepts no provider, export, file-write or mutation callback and writes nothing.'
});

// Closed list of required review checks. Required checks must be present and
// passed for a proof; the live browser rerun is optional because the repository
// CI installs no Playwright browser while the committed browser evidence test
// runs in the zero-install package suite.
export const WS10_REQUIRED_CHECK_COMMANDS = Object.freeze([
  Object.freeze({
    id: 'full-existing-suite',
    command: 'npm test',
    argv: Object.freeze(['npm', 'test']),
    kind: 'full-suite',
    required: true,
    purpose: 'Run the complete existing repository test suite through the normal root CI command.'
  }),
  Object.freeze({
    id: 'distribution-gate',
    command: 'npm run qa:distribution',
    argv: Object.freeze(['npm', 'run', 'qa:distribution']),
    kind: 'distribution',
    required: true,
    purpose: 'Run the existing distribution/release-matrix gate unchanged.'
  }),
  Object.freeze({
    id: 'site-spec-package-suite',
    command: 'npm --prefix packages/site-spec test',
    argv: Object.freeze(['npm', '--prefix', 'packages/site-spec', 'test']),
    kind: 'unit-contract',
    required: true,
    purpose: 'Run every site-spec package unit/contract/composition test slice including WS10.'
  }),
  Object.freeze({
    id: 'm0-ws1-read-check',
    command: 'node --test tests/ws1-read-check.mjs',
    argv: Object.freeze(['node', '--test', 'tests/ws1-read-check.mjs']),
    kind: 'm0-contract',
    required: true,
    purpose: 'Verify the read-only baseline and ADR contract against the real repository.'
  }),
  Object.freeze({
    id: 'm0-ws2-define-check',
    command: 'node --test tests/ws2-define-check.mjs',
    argv: Object.freeze(['node', '--test', 'tests/ws2-define-check.mjs']),
    kind: 'm0-contract',
    required: true,
    purpose: 'Verify the WS2 presets, tokens, module IDs, versioning, routes/assets and scoped CSS contract.'
  }),
  Object.freeze({
    id: 'm0-ws3-define-check',
    command: 'node --test tests/ws3-define-check.mjs',
    argv: Object.freeze(['node', '--test', 'tests/ws3-define-check.mjs']),
    kind: 'm0-contract',
    required: true,
    purpose: 'Verify the WS3 typed props, manifest, render/export safety and owner review contracts.'
  }),
  Object.freeze({
    id: 'm0-define-wiring-check',
    command: 'node --test tests/m0-define-wiring-check.mjs',
    argv: Object.freeze(['node', '--test', 'tests/m0-define-wiring-check.mjs']),
    kind: 'm0-contract',
    required: true,
    purpose: 'Verify M0 contract wiring adds no route, config, migration, package or worker behavior.'
  }),
  Object.freeze({
    id: 'ws4-design-system-check',
    command: 'node --test tests/ws4-design-system-check.mjs',
    argv: Object.freeze(['node', '--test', 'tests/ws4-design-system-check.mjs']),
    kind: 'unit-contract',
    required: true,
    purpose: 'Verify the original design-system tokens, contrast, primitives and responsive/accessibility contracts.'
  }),
  Object.freeze({
    id: 'ws9-browser-evidence-committed',
    command: 'node --test packages/site-spec/test/ws9-compose/browser-evidence.test.mjs',
    argv: Object.freeze([
      'node',
      '--test',
      'packages/site-spec/test/ws9-compose/browser-evidence.test.mjs'
    ]),
    kind: 'browser-evidence',
    required: true,
    purpose: 'Verify committed Chromium evidence at 375/768/1440 with screenshot hashes and zero failures.'
  }),
  Object.freeze({
    id: 'ws9-browser-evidence-live',
    command: 'node packages/site-spec/src/ws9-compose/browser-evidence.mjs',
    argv: Object.freeze([
      'node',
      'packages/site-spec/src/ws9-compose/browser-evidence.mjs'
    ]),
    kind: 'browser-live',
    required: false,
    purpose: 'Optional live Chromium rerun when the repository Playwright devDependencies and Chromium are installed.'
  })
]);

export const WS10_REQUIRED_CHECK_IDS = Object.freeze(
  WS10_REQUIRED_CHECK_COMMANDS.filter(entry => entry.required).map(entry => entry.id)
);
export const WS10_CHECK_COMMAND_IDS = Object.freeze(
  WS10_REQUIRED_CHECK_COMMANDS.map(entry => entry.id)
);
export const WS10_CHECK_BY_ID = Object.freeze(
  Object.fromEntries(WS10_REQUIRED_CHECK_COMMANDS.map(entry => [entry.id, entry]))
);

// M0 contracts and original architecture surfaces the review reads/checks.
export const WS10_REQUIRED_PATHS = Object.freeze([
  '.github/workflows/test.yml',
  'AGENTS.md',
  'README.md',
  'package.json',
  'package-lock.json',
  'skills-lock.json',
  'EXPORT-MANIFEST.json',
  'docs/README.md',
  'docs/M0_DEFINE_WIRING.md',
  'docs/contracts/WS1-READ.md',
  'docs/contracts/WS2-DEFINE.md',
  'docs/contracts/WS3-DEFINE.md',
  'docs/contracts/WS4-DESIGN-SYSTEM.md',
  'src/ws1-read/index.mjs',
  'src/ws2-define/index.mjs',
  'src/ws3-define/index.mjs',
  'tests/ws1-read-check.mjs',
  'tests/ws2-define-check.mjs',
  'tests/ws3-define-check.mjs',
  'tests/ws4-design-system-check.mjs',
  'tests/m0-define-wiring-check.mjs',
  'pipeline/provision-site.mjs',
  'pipeline/verify-site.mjs',
  'onboarding/worker.mjs',
  'onboarding/wrangler.jsonc',
  'onboarding/migrations',
  'onboarding/site-editor-assets-source.mjs',
  'site/render-site.mjs',
  'site/render-site-bundle.mjs',
  'distribution/release-matrix.json',
  'vendor/launch-and-own-site-editor/LICENSE',
  'vendor/launch-and-own-site-editor/PINNED_SHA',
  'vendor/launch-and-own-site-editor/lib/LIBS.json',
  'packages/site-spec/package.json',
  'packages/site-spec/index.mjs',
  'packages/site-spec/src/index.mjs',
  'packages/site-spec/src/router.mjs',
  'packages/site-spec/config.mjs',
  'packages/site-spec/src/ws5-implement',
  'packages/site-spec/src/ws6-implement',
  'packages/site-spec/src/ws7-implement',
  'packages/site-spec/src/ws8-implement',
  'packages/site-spec/src/ws9-compose',
  'packages/site-spec/src/ws10-independent',
  'packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json',
  'packages/site-spec/src/ws9-compose/fixtures/proof-home-services.json',
  'packages/site-spec/src/ws9-compose/fixtures/module-examples.json',
  'packages/site-spec/test/ws9-compose/evidence/browser-evidence.json',
  'packages/site-spec/test/ws10-independent',
  '.cursor/skills/design-taste-frontend.md'
]);

export const WS10_FORBIDDEN_PATHS = Object.freeze([
  'packages/design-system',
  'packages/site-engine',
  'src/design-renderer'
]);

export const WS10_PROOF_SPECS = Object.freeze([
  Object.freeze({
    id: 'nonprofit',
    fixture: 'packages/site-spec/src/ws9-compose/fixtures/proof-nonprofit.json',
    scopeKey: 'site:ws9-nonprofit',
    origin: 'https://cedar-ring.example',
    expectedPages: 1,
    expectedFiles: 4,
    expectedLocalAssets: 2,
    expectedRepeatedModuleIds: Object.freeze(['faq.accordion']),
    expectedOmitted: Object.freeze(['testimonials.quote-grid'])
  }),
  Object.freeze({
    id: 'home-services',
    fixture: 'packages/site-spec/src/ws9-compose/fixtures/proof-home-services.json',
    scopeKey: 'site:ws9-home-services',
    origin: 'https://copper-latch.example',
    expectedPages: 4,
    expectedFiles: 7,
    expectedLocalAssets: 4,
    expectedRepeatedModuleIds: Object.freeze(['gallery.grid']),
    expectedOmitted: Object.freeze(['testimonials.quote-grid'])
  })
]);

export const WS10_VIEWPORTS = Object.freeze([375, 768, 1440]);

// Reviewed license and manifest policy. The review compares the real
// package-lock.json, package manifests, vendor LICENSE/PINNED_SHA/LIBS.json and
// skills-lock.json against this allowlist; an unexpected dependency, license,
// pin or file hash fails the review.
export const WS10_REVIEWED_LICENSES = Object.freeze({
  allowedLicenses: Object.freeze([
    'Apache-2.0',
    'MPL-2.0',
    'MIT',
    'ISC',
    'BSD-3-Clause',
    'BSD-2-Clause',
    '0BSD'
  ]),
  rootDevDependencies: Object.freeze({
    '@axe-core/playwright': Object.freeze({
      range: '^4.14.1',
      resolvedVersion: '4.14.1',
      license: 'MPL-2.0'
    }),
    '@playwright/test': Object.freeze({
      range: '^1.65.1',
      resolvedVersion: '1.65.1',
      license: 'Apache-2.0'
    }),
    playwright: Object.freeze({
      range: '^1.65.1',
      resolvedVersion: '1.65.1',
      license: 'Apache-2.0'
    })
  }),
  expectedLockPackages: Object.freeze({
    'node_modules/@axe-core/playwright': Object.freeze({ version: '4.14.1', license: 'MPL-2.0' }),
    'node_modules/@playwright/test': Object.freeze({ version: '1.65.1', license: 'Apache-2.0' }),
    'node_modules/axe-core': Object.freeze({ version: '4.14.1', license: 'MPL-2.0' }),
    'node_modules/playwright': Object.freeze({ version: '1.65.1', license: 'Apache-2.0' }),
    'node_modules/playwright-core': Object.freeze({ version: '1.65.1', license: 'Apache-2.0' })
  }),
  vendor: Object.freeze({
    licenseId: 'MIT',
    licenseFile: 'vendor/launch-and-own-site-editor/LICENSE',
    pinnedShaFile: 'vendor/launch-and-own-site-editor/PINNED_SHA',
    libsFile: 'vendor/launch-and-own-site-editor/lib/LIBS.json',
    expectedPins: Object.freeze({
      codemirror: '6.0.1',
      '@codemirror/lang-html': '6.4.9',
      '@codemirror/theme-one-dark': '6.1.2',
      '@codemirror/state': '6.4.1',
      '@codemirror/view': '6.26.3',
      diff: '5.2.0',
      'isomorphic-git': '1.27.2',
      lucide: '1.82.0',
      esbuild: '0.24.0',
      buffer: '6.0.3'
    }),
    pinLicenses: Object.freeze({
      codemirror: 'MIT',
      '@codemirror/lang-html': 'MIT',
      '@codemirror/theme-one-dark': 'MIT',
      '@codemirror/state': 'MIT',
      '@codemirror/view': 'MIT',
      diff: 'BSD-3-Clause',
      'isomorphic-git': 'MIT',
      lucide: 'ISC',
      esbuild: 'MIT',
      buffer: 'MIT'
    }),
    expectedFiles: Object.freeze([
      'chunk-76A42BLM.js',
      'chunk-L5L3RCLM.js',
      'chunk-LPBDXIQP.js',
      'chunk-M5WQHSM6.js',
      'chunk-V5N4ZSBE.js',
      'codemirror-lang-html.js',
      'codemirror-state.js',
      'codemirror-theme-one-dark.js',
      'codemirror-view.js',
      'codemirror.js',
      'diff.js',
      'isomorphic-git.js',
      'lucide.min.js'
    ])
  }),
  skillsLock: Object.freeze({
    expectedSkillIds: Object.freeze(['design-taste-frontend']),
    instructionsOnly: true,
    expectedSources: Object.freeze({
      'design-taste-frontend': Object.freeze({
        source: 'Leonxlnx/taste-skill',
        sourceType: 'github',
        skillPath: 'skills/taste-skill/SKILL.md'
      })
    })
  })
});

// Reviewed security and asset boundaries for the original architecture.
export const WS10_SECURITY_POLICY = Object.freeze({
  allowedWorkflowActions: Object.freeze(['actions/checkout', 'actions/setup-node']),
  requiredWorkflowCommands: Object.freeze([
    'npm test',
    'npm run qa:distribution',
    'npm run preflight:onboarding',
    'node --check onboarding/worker.mjs',
    'npm start',
    'npm test'
  ]),
  productionFiles: Object.freeze([
    'onboarding/worker.mjs',
    'site/render-site.mjs',
    'site/render-site-bundle.mjs',
    'pipeline/provision-site.mjs',
    'pipeline/verify-site.mjs'
  ]),
  forbiddenProductionReferences: Object.freeze([
    'packages/site-spec',
    'ws5-implement',
    'ws6-implement',
    'ws7-implement',
    'ws8-implement',
    'ws9-compose',
    'ws10-independent'
  ]),
  forbiddenConfigReferences: Object.freeze([
    'ws5-implement',
    'ws6-implement',
    'ws7-implement',
    'ws8-implement',
    'ws9-compose',
    'ws10-independent',
    'design-renderer'
  ]),
  forbiddenMigrationPattern: /(?:^|[_-])(?:ws\d+|design|site_spec|site-spec)(?:[_-]|\.|$)/i
});

export const WS10_REVIEW_AREAS = Object.freeze([
  'm0-contract',
  'original-architecture',
  'source-licenses',
  'dependency-and-security-manifests',
  'asset-manifest',
  'unsafe-markup',
  'proof-sites-and-browser-evidence',
  'required-check-evidence',
  'owner-acceptance-exact-commit'
]);

export const WS10_CONTRACT = Object.freeze({
  schema: WS10_SCHEMA,
  version: WS10_VERSION,
  date: WS10_REVIEW_DATE,
  hub: WS10_HUB_ISSUE,
  thread: WS10_WORK_THREAD,
  repository: WS10_REPOSITORY,
  status: 'implemented-independent-review-slice',
  requirement:
    'Independent integration review against the M0 contract and original architecture; full existing npm test, ' +
    'npm run qa:distribution and relevant unit/contract/browser checks; review source licenses and dependency/security/asset ' +
    'manifest, no unsafe markup; owner acceptance of proof and exact commit.',
  areas: WS10_REVIEW_AREAS,
  requiredChecks: WS10_REQUIRED_CHECK_IDS,
  proofNotices: Object.freeze({
    proof: WS10_PROOF_NOTICE,
    acceptance: WS10_ACCEPTANCE_NOTICE
  }),
  boundaries: Object.freeze({
    ownedGlobs: Object.freeze([
      'packages/site-spec/src/ws10-independent/**',
      'packages/site-spec/test/ws10-independent/**'
    ]),
    sharedFilesEdited: false,
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false,
    providerCalls: Object.freeze([]),
    networkRequiredForReview: false,
    secondPublishingStack: false,
    canSelfApprove: false,
    note:
      'WS10 is an independent offline review over the frozen M0 contracts, the WS4-WS9 slices and repository manifests. ' +
      'It adds no route, Worker import, Wrangler key, binding, migration, dependency or release-matrix change and never ' +
      'records owner approval itself.'
  })
});

export const WS10_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws10-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws1-read@1',
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
    'ws7-implement@1',
    'ws8-implement@1',
    'ws9-compose@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./cli.mjs', './demo.mjs', './repository.mjs']),
  networkRequiredForReview: false,
  publicationBoundary:
    'Offline review and evidence validation only; no route, Worker import, Wrangler key, binding, migration, provider call, ' +
    'release-matrix or production change and no second publishing path.'
});

// Exact minimal proposal for the wiring stream. WS10 edits no shared file.
export const WS10_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS10 pure review slice from the package source entry point after the existing router exports.',
    before: "export * from './router.mjs';\n",
    after: "export * from './router.mjs';\nexport * from './ws10-independent/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS10 export and scoped CLI script without adding dependencies or workspaces.',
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
      '    "./ws10": "./src/ws10-independent/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws10": "node ./src/ws10-independent/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what:
      'The existing site-spec job runs npm test (node --test) in packages/site-spec, so test/ws10-independent/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS10_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws10-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws10-independent/*.test.mjs',
  ciEditRequired: false,
  reviewCommands: Object.freeze(WS10_REQUIRED_CHECK_COMMANDS.map(entry => entry.command)),
  note:
    'The existing site-spec CI job runs the zero-install package suite; the WS10 review CLI runs repository commands only ' +
    'when explicitly invoked and writes nothing unless a new --out path is supplied.'
});
