// WS19 multi-page / single-page composition contract (M4 hub #313).
//
// Defines the owned site document schema, route and collection model,
// breadcrumb/anchor/SEO/preview contracts and the exact minimal wiring patch
// for shared package entries. Pure data only: no Node built-ins, network or
// provider calls.

export const WS19_SCHEMA = 'launch-and-own/ws19-multi';
export const WS19_VERSION = 1;
export const MULTI_PAGE_SPEC_SCHEMA = 'launch-and-own/multi-page-site';
export const MULTI_PAGE_SPEC_VERSION = 1;
export const WS19_VALIDATION_SCHEMA = 'launch-and-own/ws19-validation';
export const WS19_VALIDATION_VERSION = 1;
export const WS19_COMPOSITION_VALIDATION_SCHEMA = 'launch-and-own/ws19-composition-validation';
export const WS19_COMPOSITION_VALIDATION_VERSION = 1;
export const WS19_COMPOSITION_SCHEMA = 'launch-and-own/ws19-composition';
export const WS19_COMPOSITION_VERSION = 1;
export const WS19_ROUTE_PLAN_SCHEMA = 'launch-and-own/ws19-route-plan';
export const WS19_ROUTE_PLAN_VERSION = 1;
export const WS19_RENDER_RESULT_SCHEMA = 'launch-and-own/ws19-render-result';
export const WS19_RENDER_RESULT_VERSION = 1;
export const WS19_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/ws19-export-manifest';
export const WS19_EXPORT_MANIFEST_VERSION = 1;
export const WS19_SEO_SCHEMA = 'launch-and-own/ws19-seo';
export const WS19_SEO_VERSION = 1;
export const WS19_PREVIEW_SCHEMA = 'launch-and-own/ws19-exact-preview';
export const WS19_PREVIEW_VERSION = 1;
export const WS19_PROVENANCE_SCHEMA = 'launch-and-own/ws19-provenance';
export const WS19_PROVENANCE_VERSION = 1;
export const WS19_CLI_SCHEMA = 'launch-and-own/ws19-cli';
export const WS19_CLI_VERSION = 1;
export const WS19_DEMO_SCHEMA = 'launch-and-own/ws19-demo';
export const WS19_DEMO_VERSION = 1;
export const WS19_CATALOG_SCHEMA = 'launch-and-own/ws19-catalog';
export const WS19_CATALOG_VERSION = 1;
export const WS19_ERROR_SCHEMA = 'launch-and-own/ws19-composition-error';
export const WS19_ERROR_VERSION = 1;

export const WS19_EXPORT_NOTICE =
  'WS19 composition output is an offline static preview/export, not an approval or a deployed website.';
export const WS19_PREVIEW_NOTICE =
  'This is an exact offline preview of the composed files, not an approved or deployed website.';
export const WS19_BUILD_NOTICE =
  'Static build output is not an approval or a deployed website.';

export const WS19_PAGE_TYPES = Object.freeze([
  'home',
  'about',
  'services',
  'service-detail',
  'contact',
  'blog',
  'article-detail'
]);

export const WS19_BASE_PAGE_TYPES = Object.freeze([
  'home',
  'about',
  'services',
  'contact',
  'blog'
]);

export const WS19_DETAIL_PAGE_TYPES = Object.freeze([
  'service-detail',
  'article-detail'
]);

export const WS19_NAV_PAGE_TYPES = Object.freeze([
  'home',
  'about',
  'services',
  'blog',
  'contact'
]);

export const WS19_PAGE_LABELS = Object.freeze({
  home: 'Home',
  about: 'About',
  services: 'Services',
  'service-detail': 'Service',
  contact: 'Contact',
  blog: 'Blog',
  'article-detail': 'Article'
});

export const WS19_ROUTE_PATTERNS = Object.freeze({
  home: Object.freeze({ urlPath: '/', filePath: 'public/index.html', alias: '/index.html' }),
  about: Object.freeze({ urlPath: '/about/', filePath: 'public/about/index.html', alias: '/about/index.html' }),
  services: Object.freeze({ urlPath: '/services/', filePath: 'public/services/index.html', alias: '/services/index.html' }),
  'service-detail': Object.freeze({ urlPattern: '/services/<slug>/', filePattern: 'public/services/<slug>/index.html' }),
  contact: Object.freeze({ urlPath: '/contact/', filePath: 'public/contact/index.html', alias: '/contact/index.html' }),
  blog: Object.freeze({ urlPath: '/blog/', filePath: 'public/blog/index.html', alias: '/blog/index.html' }),
  'article-detail': Object.freeze({ urlPattern: '/blog/<slug>/', filePattern: 'public/blog/<slug>/index.html' })
});

export const WS19_DETAIL_ROUTE_KINDS = Object.freeze({
  'service-detail': 'services',
  'article-detail': 'articles'
});

export const WS19_SHELL_SLOTS = Object.freeze({
  header: Object.freeze(['navigation.classic', 'navigation.centered', 'navigation.overlay']),
  footer: Object.freeze(['footer.simple', 'footer.multi-column'])
});

export const WS19_COLLECTION_INDEX_MODULE = 'ws19.collection-index';
export const WS19_COLLECTION_DETAIL_MODULE = 'ws19.collection-detail';

export const WS19_BUILTIN_SECTION_MODULES = Object.freeze([
  WS19_COLLECTION_INDEX_MODULE
]);

export const WS19_LIMITS = Object.freeze({
  maxServices: 6,
  maxArticles: 12,
  maxSectionsPerPage: 12,
  maxDetailTemplateSections: 6,
  maxSlugLength: 48,
  maxSpecJsonBytes: 128000
});

export const WS19_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const WS19_SECTION_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const WS19_RESERVED_SLUGS = Object.freeze([
  'index',
  'assets',
  'api',
  '_worker.js',
  '_headers',
  '_redirects',
  '_routes.json',
  'functions'
]);

export const WS19_FORBIDDEN_HOSTING_SEGMENTS = Object.freeze([
  '_worker.js',
  '_headers',
  '_redirects',
  '_routes.json',
  'functions',
  'wrangler.json',
  'wrangler.jsonc',
  'wrangler.toml'
]);

export const WS19_CONTRACT = Object.freeze({
  schema: WS19_SCHEMA,
  version: WS19_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Compose multi-page and one-page sites over home/about/services/service-detail/contact/blog/article-detail with collection routes, generated breadcrumbs and internal anchors, route validation, SEO/canonical/sitemap, exact preview, opt-in sections and no hardcoded demo links; reuse modules across pages and twice on one page.',
  spec: Object.freeze({
    schema: MULTI_PAGE_SPEC_SCHEMA,
    version: MULTI_PAGE_SPEC_VERSION,
    layouts: Object.freeze(['single-page', 'multi-page']),
    pageTypes: WS19_PAGE_TYPES,
    sections:
      'Every page opts in to its own ordered sections. Any WS17 content variant or the WS19 collection-index section can be used, repeated on one page (except one hero and one contact per page) and reused across pages with deterministic per-route instance ids.',
    collections:
      'Multi-page specs define services and articles with validated lowercase slugs; service-detail and article-detail routes are generated from those collections. Single-page specs emit home only and collection-index sections render unlinked entries.',
    shell:
      'Header/footer variants reuse the WS17 navigation.* and footer.* identities and WS4/WS12 scoped styles while rendering links from the generated WS19 route plan (including /blog/ and collection routes).'
  }),
  routes: Object.freeze({
    multiPage: Object.freeze([
      '/',
      '/about/',
      '/services/',
      '/services/<slug>/',
      '/contact/',
      '/blog/',
      '/blog/<slug>/'
    ]),
    singlePage: Object.freeze(['/']),
    validation:
      'Slugs are lowercase kebab, bounded and unique per collection; generated paths are unique, lowercase, traversal-free and never collide with hosting config names or reserved assets.'
  }),
  breadcrumbs: Object.freeze({
    generated: true,
    home: 'Home has no breadcrumb navigation.',
    base: 'Non-home base pages render Home > current page.',
    detail: 'Detail routes render Home > parent collection page > current entry, with aria-current="page" on the current item.'
  }),
  anchors: Object.freeze({
    derivation: 'lo- + first 12 hex of SHA-256(launch-and-own/scope/v1\\n<scopeKey>\\n<slot>\\n<moduleId>)',
    sections: 'Every authored section and generated detail section receives a unique derived section id used as its internal anchor; single-page shell navigation links to generated section anchors when those sections are opted in.',
    manifest: 'The bundle exposes generated route anchors and breadcrumbs; links are validated against emitted routes and ids present on the page.'
  }),
  seo: Object.freeze({
    metadata: 'Every emitted route gets deterministic safe title, description and heading derived only from validated spec content and collection entries.',
    canonicalOrigin: 'Canonical URLs, sitemap.xml and robots.txt are emitted only when an explicit strict https origin is supplied; HTML link rel=canonical remains omitted because the frozen WS3 HTML allowlist forbids link/meta property.',
    sitemap: 'sitemap.xml lists exactly the emitted page routes, including generated collection detail routes.'
  }),
  preview: Object.freeze({
    exact: true,
    rule: 'Preview pages and files are the exact bytes of the composed bundle; the preview manifest and verifyWs19ExactPreview refuse stale or tampered content.'
  }),
  links: Object.freeze({
    policy: 'All links are generated from the route plan, generated section anchors or validated mailto; no hardcoded demo/external links are emitted.'
  }),
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    runtimeChanges: Object.freeze([]),
    providerCalls: Object.freeze([]),
    networkRequired: false,
    assetPipeline: 'disabled-pending-asset-contract',
    publication:
      'Offline library/CLI/loopback preview only; no route, Worker import, Wrangler key, D1 migration, hosted onboarding change or release-matrix change is added by WS19.'
  }),
  notice: WS19_EXPORT_NOTICE
});

export const WS19_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws19-dependencies',
  version: 1,
  requires: Object.freeze([
    'ws2-define@1',
    'ws3-define@1',
    'ws4-design-system@1',
    'ws5-implement@1',
    'ws6-implement@1',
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
  secondPublishingStack: false,
  legacyRenderer: 'site/render-site.mjs (v1 stored specs unchanged)'
});

// Exact minimal proposals for the wiring stream. WS19 does not edit shared files.
export const WS19_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS19 multi-page slice from the package source entry point after the existing WS17 export.',
    before: "export * from './ws17-registry/index.mjs';\n",
    after:
      "export * from './ws17-registry/index.mjs';\nexport * from './ws19-multi/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS19 export and scoped CLI script without adding dependencies or workspaces.',
    before: '    "./ws17": "./src/ws17-registry/index.mjs"\n  },',
    after: '    "./ws17": "./src/ws17-registry/index.mjs",\n    "./ws19": "./src/ws19-multi/index.mjs"\n  },'
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace-script',
    what: 'Add ws19 CLI script mapping to ./src/ws19-multi/cli.mjs.',
    before: '    "ws17": "node ./src/ws17-registry/cli.mjs"\n  }',
    after: '    "ws17": "node ./src/ws17-registry/cli.mjs",\n    "ws19": "node ./src/ws19-multi/cli.mjs"\n  }'
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs npm test (node --test) in packages/site-spec, so test/ws19-multi/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS19_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws19-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws19-multi/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The existing site-spec CI job runs the package suite (node --test) and discovers test/ws19-multi automatically; no workflow, package dependency, root-script or shared config edit is required.'
});
