// WS6 static composition contract (M2 hub #313, work thread #332).
//
// Defines the deterministic static composition target, page shell, dependency
// handling, local responsive assets, SEO/canonical/sitemap policy, CLI commands
// and the scoped wiring/dependency patch for shared package files. Pure ESM:
// no Node built-ins, DOM globals, network or provider calls.

export const WS6_SCHEMA = 'launch-and-own/ws6-implement';
export const WS6_VERSION = 1;
export const COMPOSITION_SCHEMA = 'launch-and-own/static-composition';
export const COMPOSITION_VERSION = 1;
export const COMPOSITION_VALIDATION_SCHEMA = 'launch-and-own/composition-validation';
export const COMPOSITION_VALIDATION_VERSION = 1;
export const CLI_SCHEMA = 'launch-and-own/ws6-cli';
export const CLI_VERSION = 1;
export const CLI_COMMANDS = Object.freeze(['validate', 'preview', 'build', 'catalog']);
export const LOCAL_RESPONSIVE_ASSETS_SCHEMA = 'launch-and-own/local-responsive-assets';
export const LOCAL_RESPONSIVE_ASSETS_VERSION = 1;
export const DEPENDENCY_PLAN_SCHEMA = 'launch-and-own/module-dependency-plan';
export const DEPENDENCY_PLAN_VERSION = 1;
export const SEO_SCHEMA = 'launch-and-own/static-seo';
export const SEO_VERSION = 1;

export const WS6_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws6-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapter: './cli.mjs',
  nodeAdapterImports: Object.freeze(['node:fs/promises', 'node:http', 'node:path', 'node:url']),
  networkRequiredForRendering: false,
  assetPipeline: 'disabled-pending-asset-contract',
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)',
  publicationBoundary: 'Composition is offline static output only; it is not approval, deployment or a second publishing path.'
});

export const WS6_CONTRACT = Object.freeze({
  schema: WS6_SCHEMA,
  version: WS6_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Deterministic static composition target, page shell, optional module dependencies, CLI validate/preview/build/catalog, local responsive assets, SEO/canonical/sitemap where applicable; no network needed for basic rendering.',
  specVersion: 2,
  target: Object.freeze({
    schema: COMPOSITION_SCHEMA,
    version: COMPOSITION_VERSION,
    output: 'Immutable static bundle: WS3 render result + export manifest + SEO/local-asset metadata + deterministic files.',
    pages: 'Ordered canonical public/... paths from the WS2 route allowlist; each page is deterministic inline-CSS HTML.',
    renderContract:
      'Every composed result is verified with WS3 validateRenderResult (provenance, slot plan, scoped IDs, CSS, HTML safety, digest) and buildExportManifest/validateExportManifest.',
    scopeKey:
      'Opaque runtime scopeKey derives every instance ID; it is never written to HTML, CSS, manifests, SEO or local-asset metadata.',
    determinism:
      'Same spec + scopeKey + contactForm + origin + renderer registry produces byte-identical pages, export manifest and SEO files.'
  }),
  shell: Object.freeze({
    document: 'One root scope, skip link to #main, one header landmark, one main landmark, one footer landmark, one inline root <style> block.',
    header: 'header.centered / header.bar render brand plus emitted-route navigation with aria-current on the current page.',
    footer: 'footer.minimal / footer.columns render brand plus validated actions limited to emitted routes, #anchors or the validated contact email.',
    pageHeading: 'Pages without a hero module receive one shell-level h1 so every emitted page has exactly one h1.',
    landmarks: 'Header, main and footer slots follow WS3 slot plan order; content sections live under main in slot order with deterministic anchors.'
  }),
  dependencies: Object.freeze({
    required:
      'Descriptor requires.contentFields (for example services), requires.attachment (contactForm) and shell slots must be satisfied; missing dependencies refuse composition with structured errors.',
    optional:
      'Spec content fields bound by a module but not required by the descriptor (tagline, about, contactEmail) are optional dependencies. Renderers use validated defaults/fallbacks and never invent contact details or facts.',
    registry: 'Only modules present in the supplied WS5 registry may be composed; every registered module needs an explicit renderer.',
    renderers: 'Built-in renderers cover the 14 frozen WS2/WS3 variants; extra reviewed variants (WS7/WS8) supply renderers in the rendered registry.'
  }),
  assets: Object.freeze({
    schema: LOCAL_RESPONSIVE_ASSETS_SCHEMA,
    version: LOCAL_RESPONSIVE_ASSETS_VERSION,
    strategy:
      'Local responsive visual assets are deterministic inline scoped CSS + CSS-only responsive media frames (16/9 at desktop, 4/3 below 640px, 2-column grid >=720px, 3-column grid >=1024px).',
    externalRequests: Object.freeze([]),
    fileAssets: Object.freeze([]),
    assetPipeline: 'disabled-pending-asset-contract',
    note:
      'Frozen WS2 ASSET_RULES remains disabled and WS3 rendered-HTML allowlist forbids img/link/url()/remote assets. No network or uploaded asset is required for basic rendering.'
  }),
  seo: Object.freeze({
    always: 'Every emitted page has a unique title and meta description derived only from validated spec content and page identity.',
    canonicalOrigin:
      'Canonical origin is optional and must be an explicit, strict https origin with a lowercase DNS host. It is never inferred from preview URLs, scope keys, specs or user text.',
    withoutOrigin: 'No canonicalUrl, sitemap.xml or robots.txt is generated; page SEO stays title/description only.',
    withOrigin:
      'Canonical URLs are emitted per emitted route in public/sitemap.xml and public/robots.txt and recorded in the static SEO manifest.',
    htmlLinkPolicy:
      'Frozen WS3 validateRenderedHtml has no <link> tag or meta property attribute, so <link rel="canonical"> is not injected into HTML; canonical URLs live in sitemap.xml and the SEO manifest.',
    network: false
  }),
  cli: Object.freeze({
    schema: CLI_SCHEMA,
    version: CLI_VERSION,
    commands: CLI_COMMANDS,
    adapter: './cli.mjs',
    offline: true,
    usage: Object.freeze({
      validate: 'node packages/site-spec/src/ws6-implement/cli.mjs validate --input <spec.json> [--scope <scope>] [--contact-form <form.json>] [--origin https://example.com]',
      preview: 'node packages/site-spec/src/ws6-implement/cli.mjs preview --input <spec.json> --out <new-dir> --scope <scope> [--contact-form <form.json>] [--origin https://example.com] [--serve] [--port 4173]',
      build: 'node packages/site-spec/src/ws6-implement/cli.mjs build --input <spec.json> --out <new-dir> --scope <scope> [--contact-form <form.json>] [--origin https://example.com]',
      catalog: 'node packages/site-spec/src/ws6-implement/cli.mjs catalog'
    })
  }),
  errors: Object.freeze({
    shape: 'Structured frozen errors carry code, message, path, field, page, moduleIndex, moduleId and optional hint; generated output is never written on failure.',
    secretPolicy: 'Secret-like spec/content values are refused by WS5/WS3 validation and never echoed in CLI JSON or composed output.'
  }),
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    wiringOwner: 'wiring stream links the slice via WS6_WIRING_PATCH; WS6 owns only packages/site-spec/src/ws6-implement/** and packages/site-spec/test/ws6-implement/**',
    runtimeChanges: Object.freeze([])
  })
});

// Exact proposals for the wiring stream. WS6 does not edit these shared files.
// Each entry is a minimal text replacement (or no-op verification) with no new
// dependencies, workspaces, routes, config keys or migrations.
export const WS6_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS6 pure composition slice from the package source entry point.',
    before: "export * from './router.mjs';\n",
    after: "export * from './router.mjs';\nexport * from './ws6-implement/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS6 export and scoped CLI script without adding dependencies or workspaces.',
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
      '    "./ws6": "./src/ws6-implement/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws6": "node ./src/ws6-implement/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'package.json',
    action: 'replace',
    what: 'Add a read-only gate script that runs the package WS6 suite under the existing root CI command conventions.',
    before: [
      '    "test": "node --test pipeline/*.test.mjs onboarding/*.test.mjs site/*.test.mjs scripts/*.test.mjs skills/**/*.test.mjs clients/**/*.test.mjs integration/*.test.mjs imported/*.test.mjs assistant/*.test.mjs assistant/setup/*.test.mjs tests/ws4-orchestration/*.test.mjs tests/ws5-lifecycle/*.test.mjs tests/ws7-forms/*.test.mjs tests/ws8-existing/*.test.mjs tests/ws9-assistant/*.test.mjs tests/ws10-catalog/*.test.mjs tests/ws11-first/*.test.mjs tests/ws12-operational/*.test.mjs tests/ws13-friction/*.test.mjs tests/ws14-security/*.test.mjs tests/ws15-release/*.test.mjs tests/*-check.mjs",'
    ].join('\n'),
    after: [
      '    "test": "node --test pipeline/*.test.mjs onboarding/*.test.mjs site/*.test.mjs scripts/*.test.mjs skills/**/*.test.mjs clients/**/*.test.mjs integration/*.test.mjs imported/*.test.mjs assistant/*.test.mjs assistant/setup/*.test.mjs tests/ws4-orchestration/*.test.mjs tests/ws5-lifecycle/*.test.mjs tests/ws7-forms/*.test.mjs tests/ws8-existing/*.test.mjs tests/ws9-assistant/*.test.mjs tests/ws10-catalog/*.test.mjs tests/ws11-first/*.test.mjs tests/ws12-operational/*.test.mjs tests/ws13-friction/*.test.mjs tests/ws14-security/*.test.mjs tests/ws15-release/*.test.mjs tests/*-check.mjs",',
      '    "test:site-spec-ws6": "node --test packages/site-spec/test/ws6-implement/*.test.mjs",'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'Existing site-spec job already runs npm test (node --test) with working-directory packages/site-spec; WS6 tests under test/ws6-implement are discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS6_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws6-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws6-implement/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The repository root npm test covers src/ws*-define and standalone checks; the existing site-spec CI job runs the package test suite and automatically includes WS6 tests, so no workflow or package-dependency edit is required for CI.'
});
