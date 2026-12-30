// WS16 people/editorial variant contract (M3 hub #313, work thread #360).
//
// Defines the five original WS16 content variants, their typed collections,
// internal link semantics, media attribution/rights declarations and
// accessible rendering policy. Pure ESM: no Node built-ins, DOM globals,
// network or provider calls.

export const WS16_SCHEMA = 'launch-and-own/ws16-people';
export const WS16_VERSION = 1;
export const WS16_MODULE_VARIANTS_SCHEMA = 'launch-and-own/ws16-module-variants';
export const WS16_MODULE_VARIANTS_VERSION = 1;
export const WS16_MODULE_FIXTURES_SCHEMA = 'launch-and-own/ws16-module-fixtures';
export const WS16_MODULE_FIXTURES_VERSION = 1;
export const WS16_COMPOSITION_SCHEMA = 'launch-and-own/ws16-static-composition';
export const WS16_COMPOSITION_VERSION = 1;
export const WS16_RENDER_RESULT_SCHEMA = 'launch-and-own/ws16-render-result';
export const WS16_RENDER_RESULT_VERSION = 1;
export const WS16_EXPORT_MANIFEST_SCHEMA = 'launch-and-own/ws16-design-export';
export const WS16_EXPORT_MANIFEST_VERSION = 1;
export const WS16_CATALOG_SCHEMA = 'launch-and-own/ws16-catalog';
export const WS16_CATALOG_VERSION = 1;
export const WS16_CLI_SCHEMA = 'launch-and-own/ws16-cli';
export const WS16_CLI_VERSION = 1;
export const WS16_DEPENDENCY_PLAN_SCHEMA = 'launch-and-own/ws16-dependency-plan';
export const WS16_DEPENDENCY_PLAN_VERSION = 1;
export const WS16_EXPORT_NOTICE = 'This WS16 static export manifest is not an approval or deployed website.';

export const WS16_MODULE_IDS = Object.freeze([
  'team.people-grid',
  'team.featured-person',
  'blog.article-grid',
  'blog.article-list',
  'page-introduction.breadcrumb-banner'
]);

export const WS16_MEDIA_RIGHTS_VALUES = Object.freeze(['owned', 'licensed', 'permission-granted']);

export const WS16_VARIANT_NOTES = Object.freeze({
  'team.people-grid': Object.freeze({
    family: 'team',
    variant: 'people-grid',
    role: 'Responsive team grid with CSS-only local portrait frames, names, roles, optional bios and media attribution.',
    accessibleControls: 'Section h2, card h3 names, labelled role="region" portrait frames with required alt text, readable role/bio order and no interactive controls.',
    fallback: 'At least one validated person with name, role and required portrait alt is mandatory; no credentials or social links are invented.',
    linkSemantics: 'No links emitted; team items carry no href fields.'
  }),
  'team.featured-person': Object.freeze({
    family: 'team',
    variant: 'featured-person',
    role: 'Single featured person profile pairing a CSS-only local portrait frame with prose bio and optional highlights.',
    accessibleControls: 'Section h2, person name h3, labelled portrait frame with required alt text, prose bio and list semantics for optional highlights.',
    fallback: 'At least one featured person with required name, role, bio and portrait alt; highlights are omitted cleanly when empty.',
    linkSemantics: 'No links emitted; featured person carries no href fields.'
  }),
  'blog.article-grid': Object.freeze({
    family: 'blog',
    variant: 'article-grid',
    role: 'Responsive article card grid with CSS-only media frames, attribution, metadata and validated internal link semantics.',
    accessibleControls: 'Section h2, article cards with h3 titles, labelled media frames with required alt text, metadata in readable order and focus rings on real links only.',
    fallback: 'Only validated route or fragment hrefs emit links; missing or invalid destinations keep the title as a plain heading and emit no empty anchor.',
    linkSemantics: 'href is restricted to deterministic internal routes or fragments validated with WS5 validateInternalLink; external URLs, asset paths and schemes are refused.'
  }),
  'blog.article-list': Object.freeze({
    family: 'blog',
    variant: 'article-list',
    role: 'Single-column editorial article list with wide dividers, metadata rows and validated internal link semantics, no media frames.',
    accessibleControls: 'Section h2, article/list semantics, h3 titles, readable summary then metadata order and focus rings on real links only.',
    fallback: 'Missing destinations keep plain title headings; no media frames, remote assets, invented authors or invented dates are emitted.',
    linkSemantics: 'href is restricted to deterministic internal routes or fragments validated with WS5 validateInternalLink; external URLs, asset paths and schemes are refused.'
  }),
  'page-introduction.breadcrumb-banner': Object.freeze({
    family: 'page-introduction',
    variant: 'breadcrumb-banner',
    role: 'Page introduction banner with a breadcrumb trail derived from emitted routes plus eyebrow, heading, intro and optional CSS-only visual panel.',
    accessibleControls: 'Breadcrumb nav landmark has aria-label, ordered list semantics and aria-current on the current page; heading level coordinates with the page hero to keep exactly one h1; optional banner frame requires alt text.',
    fallback: 'Breadcrumbs come only from emitted pages/routes; heading falls back to the validated page metadata; a banner label without bannerAlt renders no frame.',
    linkSemantics: 'Breadcrumb links are generated solely from emitted pages and canonical route paths; no supplied href or invented path is accepted.'
  })
});

export const WS16_ACCESSIBILITY_CONTRACT = Object.freeze({
  landmarks: 'Pages composed through WS16 keep one header, one main and one footer landmark plus the skip link to #main; breadcrumb nav carries aria-label="Breadcrumb".',
  headings: 'One h1 per page. Module headings use h2; people and article titles use h3; breadcrumb-banner uses h1 only when the page has no other h1, otherwise h2.',
  keyboard: 'Links use WS4 focus-visible rings; all interactive elements are native anchors with >=44px touch targets and no script-only controls.',
  touchTargets: 'Anchors inside WS16 modules keep min-height var(--lo-density-touch-target) (>=44px) at every breakpoint.',
  reducedMotion: 'WS16 adds no motion; inherited WS4 prefers-reduced-motion rules force 0ms transitions and remove transforms.',
  noRemoteAssets: 'All media are CSS-only responsive frames via WS4 renderMedia with role="region" labels and no img, picture, src, url() or remote request.',
  noFabricatedContent: 'Names, roles, bios, dates, authors, categories, metadata and attributions come only from validated supplied props; missing destinations or media become plain headings or omitted frames.',
  linkSemantics: 'Only validated internal route or fragment targets in article items emit anchors; missing or invalid destinations stay plain headings and readable text.'
});

export const WS16_CONTRACT = Object.freeze({
  schema: WS16_SCHEMA,
  version: WS16_VERSION,
  status: 'implemented-offline-slice',
  requirement:
    'Implement team.people-grid, team.featured-person, blog.article-grid, blog.article-list and page-introduction.breadcrumb-banner with typed collections/link semantics, media attribution and accessible responsive design.',
  specVersion: 2,
  variants: Object.freeze(WS16_MODULE_IDS.map(id => Object.freeze({
    id,
    ...WS16_VARIANT_NOTES[id]
  }))),
  registry: Object.freeze({
    id: 'launch-and-own/default-registry+ws16',
    extension: 'extendModuleRegistry(DEFAULT_MODULE_REGISTRY, WS16_MODULE_DESCRIPTORS)',
    selectedOnly: 'The five variants are accepted only by the explicitly extended WS16 registry; DEFAULT_MODULE_REGISTRY is unchanged and refuses them as unknown_module_id.'
  }),
  props: Object.freeze({
    placement: 'Module entry { id, page?, props? }; module-level props are closed typed objects validated by WS5 validateSchemaValue against the registered descriptor schema.',
    builtins: 'Module-level props are refused for the 14 frozen WS2/WS3 variants; built-in props continue to derive only from the closed spec fields.',
    collections: 'Repeatable people and article collections use WS5 objectList with bounded minItems/maxItems and nested closed fields.',
    links: 'Article href values are optional and validated as internal route or fragment destinations with WS5 validateInternalLink; invalid/external targets are refused at validation and never emit anchors in rendering.',
    media: 'Team and article-grid items require accessible alt text, support optional opaque attribution credit text and declare media rights metadata (owned/licensed/permission-granted, default owned for generated CSS-only local frames).',
    breadcrumbs: 'Breadcrumb trails are derived only from emitted pages and their canonical route paths.'
  }),
  composition: Object.freeze({
    target: 'Deterministic offline static HTML bundles using the WS4 design system, WS5 validation/link rules, WS16 extra scoped styles, WS6 shell renderers/metadata/SEO helpers and WS3 HTML/CSS safety validators.',
    boundary:
      'Frozen WS3 design manifest and WS6 validateForComposition currently reject module ids outside the 14 frozen variants (module_not_in_render_contract). WS16 therefore provides its own pure composition adapter and WS16-schema render/export records without editing shared files; the wiring stream/owner can extend the frozen manifest later.',
    determinism: 'Same spec + scopeKey + contactForm + origin + renderer registry produces byte-identical pages, manifest and SEO files.',
    noScopeKeyLeak: 'The opaque scopeKey is used only to derive instance IDs and is never emitted in HTML, CSS, manifests, errors or SEO.'
  }),
  fixtures: Object.freeze({
    moduleFixtureSchema: WS16_MODULE_FIXTURES_SCHEMA,
    moduleFixtureVersion: WS16_MODULE_FIXTURES_VERSION,
    siteFixtures: Object.freeze([
      'packages/site-spec/test/ws16-people/fixtures/site-spec-ws16.fieldnote.json',
      'packages/site-spec/test/ws16-people/fixtures/site-spec-ws16.signal.json'
    ]),
    moduleFixtures: 'packages/site-spec/test/ws16-people/fixtures/module-fixtures.json'
  }),
  assets: Object.freeze({
    pipeline: 'disabled-pending-asset-contract',
    assetPipeline: 'disabled-pending-asset-contract',
    enabled: false,
    status: 'disabled-pending-asset-contract',
    externalRequests: Object.freeze([]),
    fileAssets: Object.freeze([]),
    mediaStrategy: 'CSS-only responsive media frames via WS4 renderMedia, recorded with remote:false and src:null plus alt/attribution/rights metadata'
  }),
  accessibility: WS16_ACCESSIBILITY_CONTRACT,
  boundaries: Object.freeze({
    sharedFilesEdited: false,
    ws7Independent: true,
    wiringOwner: 'wiring stream links the slice; WS16 owns only packages/site-spec/src/ws16-people/** and packages/site-spec/test/ws16-people/**',
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false
  })
});

export const WS16_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws16-dependencies',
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

// Exact proposals for the wiring stream. WS16 does not edit shared files.
export const WS16_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS16 pure people/editorial variant slice from the package source entry point.',
    before: "export * from './ws10-independent/index.mjs';\n",
    after: "export * from './ws10-independent/index.mjs';\nexport * from './ws16-people/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS16 export and scoped CLI script without adding dependencies or workspaces.',
    before: '    "./ws10": "./src/ws10-independent/index.mjs"\n',
    after: '    "./ws10": "./src/ws10-independent/index.mjs",\n    "./ws16": "./src/ws16-people/index.mjs"\n'
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job already runs npm test (node --test) in packages/site-spec, so test/ws16-people/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS16_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws16-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws16-people/*.test.mjs',
  ciEditRequired: false,
  rootTestNote:
    'The site-spec CI job runs the package test suite; WS16 tests under test/ws16-people are discovered without workflow, package-dependency or root-script changes.'
});
