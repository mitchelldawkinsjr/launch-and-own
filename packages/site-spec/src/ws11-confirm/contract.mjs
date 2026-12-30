// WS11 M3 confirmation contract (hub #313).
//
// Confirms the observed M2 versions, registry/schema/asset/test conventions
// and first 10 variants, assigns nonoverlapping paths and design specs for the
// 25 new variants across WS12-WS16 (plus WS17 reconciliation), records the
// final original appearance direction and the 35-variant / 18-family catalog
// completion matrix. The scoped plan stays pending owner approval until a
// separate owner approval record matches the exact plan digest.
//
// Pure data only: no Node built-ins, DOM globals, network, provider calls,
// callbacks or shared-file edits.

export const WS11_SCHEMA = 'launch-and-own/ws11-confirm';
export const WS11_VERSION = 1;
export const WS11_BASELINE_SCHEMA = 'launch-and-own/ws11-m2-baseline';
export const WS11_BASELINE_VERSION = 1;
export const WS11_CONVENTIONS_SCHEMA = 'launch-and-own/ws11-conventions';
export const WS11_CONVENTIONS_VERSION = 1;
export const WS11_CONVENTIONS_REPORT_SCHEMA = 'launch-and-own/ws11-conventions-report';
export const WS11_CONVENTIONS_REPORT_VERSION = 1;
export const WS11_MATRIX_SCHEMA = 'launch-and-own/ws11-catalog-completion-matrix';
export const WS11_MATRIX_VERSION = 1;
export const WS11_PLAN_SCHEMA = 'launch-and-own/ws11-m3-scoped-plan';
export const WS11_PLAN_VERSION = 1;
export const WS11_OWNER_APPROVAL_SCHEMA = 'launch-and-own/ws11-owner-approval';
export const WS11_OWNER_APPROVAL_VERSION = 1;
export const WS11_CATALOG_SCHEMA = 'launch-and-own/ws11-catalog';
export const WS11_CATALOG_VERSION = 1;
export const WS11_CLI_SCHEMA = 'launch-and-own/ws11-cli';
export const WS11_CLI_VERSION = 1;
export const WS11_DEMO_SCHEMA = 'launch-and-own/ws11-demo';
export const WS11_DEMO_VERSION = 1;
export const WS11_REPOSITORY_EVIDENCE_SCHEMA = 'launch-and-own/ws11-repository-evidence';
export const WS11_REPOSITORY_EVIDENCE_VERSION = 1;

export const WS11_HUB_ISSUE = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
export const WS11_REPOSITORY = 'mitchelldawkinsjr/launch-and-own';
export const WS11_RECORD_DATE = '2026-12-30';
export const WS11_PLAN_SCOPE = 'M3-website-component-catalog';

export const WS11_PLAN_NOTICE =
  'This WS11 scoped plan records the observed M2 baseline, conventions, path assignments, design specs, appearance direction and 35-variant catalog matrix; it remains pending owner approval until a separate owner approval record matches this exact plan digest.';
export const WS11_APPROVAL_NOTICE =
  'WS11 owner approval approves this exact scoped M3 plan digest only; it is not implementation acceptance, deployment or live-service acceptance.';

export const WS11_OWNER_APPROVAL_CONTRACT = Object.freeze({
  schema: WS11_OWNER_APPROVAL_SCHEMA,
  version: WS11_OWNER_APPROVAL_VERSION,
  scope: WS11_PLAN_SCOPE,
  decisions: Object.freeze(['approved', 'changes-requested', 'rejected']),
  requiredRecordFields: Object.freeze([
    'schema',
    'version',
    'notice',
    'scope',
    'reviewer',
    'role',
    'decision',
    'recordedAt',
    'planDigest',
    'notes'
  ]),
  ownerGate:
    'Only decision "approved", the exact M3 plan scope, a real owner reviewer/role, a YYYY-MM-DD date and an exact matching planDigest pass. ' +
    'The automated slice never creates an approval record on the owner behalf.',
  callbackPolicy: 'Verification accepts no provider, export, file-write or mutation callback and writes nothing.'
});

export const WS11_PLAN_STATUS = 'blocked-pending-m2-acceptance';
export const WS11_PLAN_APPROVED_STATUS = 'owner-approved';

// Accepted M2 implementation versions and structural facts confirmed by WS11.
// These values are compared against the live M2 module exports by baseline.mjs.
export const WS11_M2_ACCEPTED_VERSIONS = Object.freeze({
  'ws2-define': Object.freeze({
    contractVersion: 1,
    currentSpecVersion: 2,
    legacySpecVersion: 1,
    presetIds: Object.freeze(['fieldnote', 'signal']),
    colorModes: Object.freeze(['light', 'dark']),
    densityModes: Object.freeze(['comfortable', 'compact']),
    tokenCount: 63,
    familyCount: 7,
    variantCount: 14,
    routeIds: Object.freeze(['index', 'about', 'services', 'contact']),
    assetRulesEnabled: false
  }),
  'ws3-define': Object.freeze({
    contractVersion: 1,
    assetContractVersion: 1,
    assetPipelineEnabled: false,
    allowedHtmlTagCount: 28,
    allowedClassCount: 47,
    typedPropsModuleCount: 14
  }),
  'ws4-design-system': Object.freeze({
    designSystemVersion: 1,
    tokenCount: 63,
    presetIds: Object.freeze(['fieldnote', 'signal']),
    brandingFields: Object.freeze(['name', 'accent', 'accentForeground', 'focusRing'])
  }),
  'ws5-implement': Object.freeze({
    validatorVersion: 1,
    contractVersion: 1,
    schemaVersion: 1,
    registryVersion: 1,
    moduleVersion: 1,
    typedSchemaVersion: 1,
    fieldTypeIds: Object.freeze(['text', 'textArray', 'email', 'contactForm', 'boolean', 'enum', 'objectList']),
    defaultRegistryModuleCount: 14,
    builtInModuleCount: 14,
    supportedSpecVersions: Object.freeze([1, 2])
  }),
  'ws6-implement': Object.freeze({
    ws6Version: 1,
    compositionVersion: 1,
    localResponsiveAssetsVersion: 1,
    cliVersion: 1,
    cliCommands: Object.freeze(['validate', 'preview', 'build', 'catalog']),
    assetPipeline: 'disabled-pending-asset-contract'
  }),
  'ws7-implement': Object.freeze({
    schema: 'launch-and-own/ws7-implement',
    version: 1,
    variantIds: Object.freeze([
      'navigation.classic',
      'footer.simple',
      'hero.split',
      'about.split-story',
      'services.icon-grid'
    ]),
    rendererIds: Object.freeze([
      'navigation.classic',
      'footer.simple',
      'hero.split',
      'about.split-story',
      'services.icon-grid'
    ])
  }),
  'ws8-implement': Object.freeze({
    schema: 'launch-and-own/ws8-implement',
    version: 1,
    moduleIds: Object.freeze([
      'cta.banner',
      'faq.accordion',
      'testimonials.quote-grid',
      'gallery.grid',
      'contact.contact-details'
    ]),
    registryModuleCount: 19,
    defaultRegistryModuleCount: 14,
    rendererIds: Object.freeze([
      'cta.banner',
      'faq.accordion',
      'testimonials.quote-grid',
      'gallery.grid',
      'contact.contact-details'
    ])
  }),
  'ws9-compose': Object.freeze({
    schema: 'launch-and-own/ws9-compose',
    version: 1,
    supportedModuleIds: Object.freeze([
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
    ]),
    viewportWidths: Object.freeze([375, 768, 1440])
  }),
  'ws10-independent': Object.freeze({
    schema: 'launch-and-own/ws10-independent',
    version: 1,
    reviewAreas: Object.freeze([
      'm0-contract',
      'original-architecture',
      'source-licenses',
      'dependency-and-security-manifests',
      'asset-manifest',
      'unsafe-markup',
      'proof-sites-and-browser-evidence',
      'required-check-evidence',
      'owner-acceptance-exact-commit'
    ]),
    requiredCheckIds: Object.freeze([
      'full-existing-suite',
      'distribution-gate',
      'site-spec-package-suite',
      'm0-ws1-read-check',
      'm0-ws2-define-check',
      'm0-ws3-define-check',
      'm0-define-wiring-check',
      'ws4-design-system-check',
      'ws9-browser-evidence-committed'
    ]),
    optionalCheckIds: Object.freeze(['ws9-browser-evidence-live']),
    ownerDecisions: Object.freeze(['approved', 'changes-requested', 'rejected'])
  })
});

export const WS11_FOUNDATION_VARIANT_IDS = Object.freeze([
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

export const WS11_FOUNDATION_EXPECTATIONS = Object.freeze([
  Object.freeze({ id: 'navigation.classic', library: 'ws7-implement', family: 'navigation', kind: 'shell', shellSlot: 'header', order: 'first' }),
  Object.freeze({ id: 'footer.simple', library: 'ws7-implement', family: 'footer', kind: 'shell', shellSlot: 'footer', order: 'last' }),
  Object.freeze({ id: 'hero.split', library: 'ws7-implement', family: 'hero', kind: 'content', shellSlot: null, order: 'first-content' }),
  Object.freeze({ id: 'about.split-story', library: 'ws7-implement', family: 'about', kind: 'content', shellSlot: null, order: null }),
  Object.freeze({ id: 'services.icon-grid', library: 'ws7-implement', family: 'services', kind: 'content', shellSlot: null, order: null }),
  Object.freeze({ id: 'cta.banner', library: 'ws8-implement', family: 'cta', kind: 'content', shellSlot: null, order: 'after-hero-before-contact' }),
  Object.freeze({ id: 'faq.accordion', library: 'ws8-implement', family: 'faq', kind: 'content', shellSlot: null, order: null }),
  Object.freeze({ id: 'testimonials.quote-grid', library: 'ws8-implement', family: 'testimonials', kind: 'content', shellSlot: null, order: null }),
  Object.freeze({ id: 'gallery.grid', library: 'ws8-implement', family: 'gallery', kind: 'content', shellSlot: null, order: null }),
  Object.freeze({ id: 'contact.contact-details', library: 'ws8-implement', family: 'contact', kind: 'content', shellSlot: null, order: 'last-content' })
]);

export const WS11_TOTAL_VARIANT_COUNT = 35;
export const WS11_TOTAL_FAMILY_COUNT = 18;
export const WS11_PLANNED_VARIANT_COUNT = 25;
export const WS11_FOUNDATION_VARIANT_COUNT = 10;

// Exact nonoverlapping path assignment for every M3 stream. WS11 owns only its
// own confirmation paths; each sibling stream owns one source and one test
// directory below packages/site-spec with no shared-file edits.
export const WS11_OWNED_GLOBS = Object.freeze([
  'packages/site-spec/src/ws11-confirm/**',
  'packages/site-spec/test/ws11-confirm/**'
]);

export const WS11_STREAM_PATHS = Object.freeze({
  WS11: Object.freeze({
    id: 'WS11',
    name: 'Confirmation, conventions and scoped plan',
    slug: 'ws11-confirm',
    sourceDir: 'packages/site-spec/src/ws11-confirm',
    testDir: 'packages/site-spec/test/ws11-confirm',
    sourceGlob: 'packages/site-spec/src/ws11-confirm/**',
    testGlob: 'packages/site-spec/test/ws11-confirm/**',
    dependsOn: Object.freeze([])
  }),
  WS12: Object.freeze({
    id: 'WS12',
    name: 'Shell and hero',
    slug: 'ws12-shell-hero',
    sourceDir: 'packages/site-spec/src/ws12-shell-hero',
    testDir: 'packages/site-spec/test/ws12-shell-hero',
    sourceGlob: 'packages/site-spec/src/ws12-shell-hero/**',
    testGlob: 'packages/site-spec/test/ws12-shell-hero/**',
    dependsOn: Object.freeze(['WS11'])
  }),
  WS13: Object.freeze({
    id: 'WS13',
    name: 'Service and story',
    slug: 'ws13-service-story',
    sourceDir: 'packages/site-spec/src/ws13-service-story',
    testDir: 'packages/site-spec/test/ws13-service-story',
    sourceGlob: 'packages/site-spec/src/ws13-service-story/**',
    testGlob: 'packages/site-spec/test/ws13-service-story/**',
    dependsOn: Object.freeze(['WS11'])
  }),
  WS14: Object.freeze({
    id: 'WS14',
    name: 'Trust and projects',
    slug: 'ws14-trust-projects',
    sourceDir: 'packages/site-spec/src/ws14-trust-projects',
    testDir: 'packages/site-spec/test/ws14-trust-projects',
    sourceGlob: 'packages/site-spec/src/ws14-trust-projects/**',
    testGlob: 'packages/site-spec/test/ws14-trust-projects/**',
    dependsOn: Object.freeze(['WS11'])
  }),
  WS15: Object.freeze({
    id: 'WS15',
    name: 'Conversion',
    slug: 'ws15-conversion',
    sourceDir: 'packages/site-spec/src/ws15-conversion',
    testDir: 'packages/site-spec/test/ws15-conversion',
    sourceGlob: 'packages/site-spec/src/ws15-conversion/**',
    testGlob: 'packages/site-spec/test/ws15-conversion/**',
    dependsOn: Object.freeze(['WS11'])
  }),
  WS16: Object.freeze({
    id: 'WS16',
    name: 'People and editorial',
    slug: 'ws16-people-editorial',
    sourceDir: 'packages/site-spec/src/ws16-people-editorial',
    testDir: 'packages/site-spec/test/ws16-people-editorial',
    sourceGlob: 'packages/site-spec/src/ws16-people-editorial/**',
    testGlob: 'packages/site-spec/test/ws16-people-editorial/**',
    dependsOn: Object.freeze(['WS11'])
  }),
  WS17: Object.freeze({
    id: 'WS17',
    name: 'Registry reconciliation',
    slug: 'ws17-reconcile',
    sourceDir: 'packages/site-spec/src/ws17-reconcile',
    testDir: 'packages/site-spec/test/ws17-reconcile',
    sourceGlob: 'packages/site-spec/src/ws17-reconcile/**',
    testGlob: 'packages/site-spec/test/ws17-reconcile/**',
    dependsOn: Object.freeze(['WS12', 'WS13', 'WS14', 'WS15', 'WS16'])
  })
});

export const WS11_STREAM_ORDER = Object.freeze(['WS12', 'WS13', 'WS14', 'WS15', 'WS16', 'WS17']);

export const WS11_COMMON_STREAM_RULES = Object.freeze([
  'Edit only the assigned source and test globs; never edit shared README.md, AGENTS.md, package.json, docs/README.md, workflows, app manifests, config, entry points, routers or migrations.',
  'Keep pure ESM core modules free of Node built-ins, DOM globals, network calls, provider calls and callbacks; Node CLI/demo/repository adapters stay in separate files.',
  'Register only the stream variants through WS5 defineModuleDescriptor and an explicit WS5 registry extension; never mutate DEFAULT_MODULE_REGISTRY or accept arbitrary module ids.',
  'Reuse frozen WS2 routes/tokens, WS3 allowlisted tags/classes/attributes and safety validators, WS4 tokens/primitives/CSS helpers, WS5 schema/validator/link/instance helpers and WS6 metadata/local-asset helpers instead of copying templates.',
  'Add no route, Worker import, Wrangler key/binding/route, D1 migration, runtime dependency, npm workspace, release-matrix surface or second publishing path.',
  'Add no remote asset, img, script, inline style, raw HTML, arbitrary URL, custom non-token CSS value, fabricated contact detail, fabricated testimonial or invented business claim.',
  'Provide deterministic fixtures for both presets (fieldnote light comfortable and signal dark compact), unit/contract/composition tests and an offline runnable demo or CLI.',
  'Every rendered page must pass WS3 validateRenderedHtml, WS2 validateScopedCss, WS5 link/instance validation and reduced-motion/focus/touch-target checks at 375/768/1440.'
]);

export const WS11_STREAM_ACCEPTANCE = Object.freeze({
  WS11: Object.freeze([
    'Confirm observed M2 versions, registry/schema/asset/test conventions and all first 10 variants from live M2 module exports and repository fixtures.',
    'Assign nonoverlapping paths and complete design specs for the 25 planned variants across WS12-WS16 plus WS17 reconciliation.',
    'Record the final original appearance direction and a 35-variant / 18-family catalog completion matrix.',
    'Provide a deterministic scoped plan digest and a separate owner approval gate that refuses stale, substituted, non-approved or callback-bearing records without writing or self-approving.'
  ]),
  WS12: Object.freeze([
    'Implement navigation.centered, navigation.overlay, footer.multi-column, hero.centered and hero.slider as original shell/hero variants.',
    'Provide responsive mobile navigation using native keyboard-accessible semantics without script or hover-only controls; overlay navigation must not trap or force motion.',
    'Slider must be keyboard controllable, must not autoplay or force motion, must respect prefers-reduced-motion and must not emit a fake pause control; its manual-only policy satisfies accessible pause by never advancing on its own.',
    'Ship typed descriptors, renderers, scoped styles, both-preset fixtures, tests and an offline runnable demo/CLI.'
  ]),
  WS13: Object.freeze([
    'Implement about.editorial, services.image-grid, services.list, features.card-grid and features.alternating with original layouts and scoped styles.',
    'Typed repeatable items use WS5 objectList schemas with bounded counts and safe text; feature media frames require accessible alt text.',
    'Keep layouts visibly distinct from each other and from the M2 foundation variants; reuse WS4 primitives and tokens only.',
    'Ship descriptors, renderers, scoped styles, both-preset fixtures, tests and an offline runnable demo/CLI.'
  ]),
  WS14: Object.freeze([
    'Implement trust.logo-strip, trust.credentials, statistics.metrics-grid, gallery.project-showcase, projects.project-grid and projects.progress-cards.',
    'Every media item carries accessible alt text and explicit rights permission metadata; rendering remains CSS-only local frames while the asset pipeline is disabled.',
    'Metrics and progress render only supplied validated values and states; never infer, animate, round or invent proof, certifications, clients or progress.',
    'Ship typed repeatable item schemas, renderers, scoped styles, fixtures, tests and an offline runnable demo/CLI.'
  ]),
  WS15: Object.freeze([
    'Implement testimonials.carousel, cta.split, pricing.plan-grid and contact.split-form with keyboard-accessible controls and no forced motion.',
    'Pricing plans display validated price, billing period, features and terms verbatim without hidden fees, currency conversion or invented plan claims.',
    'contact.split-form submits only through a declared approved contact adapter validated by the existing contactForm contract; otherwise it visibly states that the online form is unavailable or offers only a consented validated contact link, and it never emits fake success feedback.',
    'Ship descriptors, renderers, scoped styles, both-preset fixtures, tests and an offline runnable demo/CLI.'
  ]),
  WS16: Object.freeze([
    'Implement team.people-grid, team.featured-person, blog.article-grid, blog.article-list and page-introduction.breadcrumb-banner.',
    'Typed collections carry bounded repeatable items, media attribution/alt text and link semantics limited to validated route or fragment destinations; missing destinations render plain headings instead of fake links.',
    'Breadcrumbs derive only from emitted routes/pages and keep exactly one h1 per page in coordination with the shell.',
    'Ship descriptors, renderers, scoped styles, both-preset fixtures, tests and an offline runnable demo/CLI.'
  ]),
  WS17: Object.freeze([
    'Integrate all 25 newly reviewed variants with the 10 accepted foundation variants into one reconciled 35-variant / 18-family catalog registry without changing the frozen 14-variant default registry.',
    'Validate every schema fixture, dependency declaration, version combination, deterministic ID, token contrast pair, duplicate-id/duplicate-layout check and per-module isolated rendering.',
    'Prove no copied templates or duplicate implementation by requiring each variant to own a distinct renderer entry and scoped style contribution reused through shared primitives.',
    'Ship reconciliation catalog, validation reports, both-preset fixtures, tests and an offline runnable demo/CLI; keep shared entry wiring for the wiring stream.'
  ])
});

// Final original appearance direction for the M3 catalog. No new tokens, no
// template reuse outside this repository and no copied external templates.
export const WS11_APPEARANCE_DIRECTION = Object.freeze({
  schema: 'launch-and-own/ws11-appearance-direction',
  version: 1,
  status: 'final-original-appearance-direction-for-M3',
  sourceContracts: Object.freeze(['WS2-DEFINE@1', 'WS4-DESIGN-SYSTEM@1']),
  tokenPolicy:
    'No new semantic tokens. Every M3 variant consumes only the closed 63 --lo-* tokens through WS4 primitives and token-based scoped CSS; raw colors stay only in token declarations.',
  presetDirections: Object.freeze({
    fieldnote: Object.freeze({
      direction: 'Warm editorial journal',
      defaultColorMode: 'light',
      defaultDensity: 'comfortable',
      signature:
        'Paper and clay surfaces, bookish serif display with humanist sans body, generous line height, soft 14px radii, patient spacing and calm single-focus sections.',
      m3Expression:
        'New fieldnote variants favor editorial rhythm, visible prose measures, quiet rules, centered or asymmetric print-like compositions and soft card groups without glass, neon, gradients or scrapbook clutter.',
      avoids: Object.freeze([
        'neon gradients',
        'glassmorphism or 3D effects',
        'all-caps compressed display',
        'remote fonts',
        'stock collages',
        'motion longer than 300ms or looping motion'
      ])
    }),
    signal: Object.freeze({
      direction: 'Precision studio',
      defaultColorMode: 'dark',
      defaultDensity: 'compact',
      signature:
        'Cool mineral surfaces, geometric system sans display with tight tracking, small 6px radii, mono labels, compact structural rhythm and direct high-contrast hierarchy.',
      m3Expression:
        'New signal variants favor precise grids, structured metadata strips, technical labels, firm alignment and restrained panels with crisp borders and no motion over 300ms.',
      avoids: Object.freeze([
        'serif display',
        'scrapbook textures',
        'pastel gradients',
        'oversized pill shapes',
        'looping animation',
        'decorative noise'
      ])
    })
  }),
  sharedPrinciples: Object.freeze([
    'Every variant reads as original Launch & Own work built from WS4 primitives and tokens; no copied external templates, no duplicated implementation between sibling variants and no fork of the publishing stack.',
    'Variants in one family share content semantics and accessibility but differ in composition, rhythm and information hierarchy so choosing a variant is a real design choice.',
    'Surfaces stay flat and typographic; depth comes from borders, spacing, type scale and token contrast rather than shadows, blur or gradients.',
    'Media is CSS-only local responsive framing while the asset pipeline is disabled; when licensed media is later enabled it must carry alt text, rights metadata, content-addressed paths and owner approval.',
    'Interactions are native anchors, details/summary disclosures and form controls with visible focus rings, 44px touch targets and no script-only behavior.',
    'Motion is optional, user-initiated and never forced; prefers-reduced-motion forces 0ms duration, linear easing and removes transforms.',
    'Proof, pricing, people, credentials, projects and progress display only supplied validated content and never invent facts, claims, logos or testimonials.',
    'Mobile-first layouts use min-width 0, wrapping and breakpoints at 640px, 720px and 1024px; no horizontal overflow at 375, 768 or 1440.'
  ]),
  familyDirections: Object.freeze({
    navigation: 'Centered brand or native disclosure overlay navigation with calm balanced links and clear current-page state; never hover-only or script-triggered.',
    footer: 'Columnar footer groupings built from emitted routes/sections and validated contact destinations; no invented link labels or destinations.',
    hero: 'Centered typographic statement or manual-only keyboard slider; one h1, no forced motion and no fake controls.',
    about: 'Editorial magazine treatment with measured prose, quiet rules and local CSS framing; no invented facts or pull quotes.',
    services: 'Image-grid pairs validated services with CSS-only frames; list uses numbered editorial rows; both remain clearly distinct from icon-grid.',
    cta: 'Banner or split call-to-action with one validated destination or an honest omitted action; never invents a contact route.',
    faq: 'Native details/summary disclosures with clear question hierarchy and readable answers without script.',
    testimonials: 'Quoted proof cards or a manual-only keyboard carousel with visible attribution; never fabricates quotes.',
    gallery: 'Grid or featured project showcase of CSS-only local frames with required alt text and caption attribution.',
    features: 'Uniform card grid or alternating media/text rows built from typed repeatable feature items with restrained icon-free typography.',
    trust: 'Text-and-frame proof strip or credential cards with explicit permission/alt metadata and no invented endorsements.',
    statistics: 'Quiet metric grid with visible source context and static readable numbers; no animated counters or inferred trends.',
    projects: 'Project showcase, grid or progress cards with honest supplied status and accessibly described CSS-only frames.',
    pricing: 'Clear plan columns with verbatim validated price, billing period, features and terms; no hidden fees or fabricated comparisons.',
    contact: 'Split form only with a declared approved adapter; otherwise honest unavailable state or consented validated contact link; never fake success.',
    team: 'People grid or single featured person split with accessible CSS-only portrait frames and no fictional credentials.',
    blog: 'Article grid with media attribution or editorial list with metadata; validated internal link semantics only.',
    'page-introduction': 'Breadcrumb trail plus banner introduction derived from emitted pages; one h1 per page, responsive stacked mobile layout.'
  })
});

export const WS11_CONVENTIONS = Object.freeze({
  contractSchema: WS11_CONVENTIONS_SCHEMA,
  contractVersion: WS11_CONVENTIONS_VERSION,
  registry: Object.freeze({
    summary:
      'WS5 typed descriptor/registry APIs are the only registration path; DEFAULT_MODULE_REGISTRY stays frozen at the 14 WS2/WS3 built-ins.',
    rules: Object.freeze([
      'Every variant id is <family>.<variant> with lowercase letters, digits and hyphens and matches the WS2 MODULE_ID_PATTERN.',
      'Each descriptor is built with defineModuleDescriptor and full closed metadata: id, family, variant, kind, label, description, version 1, contractVersion 1, schemaVersion 1, typed fields, bindings, presetSupport both presets, defaultPage, order, shellSlot and requires.',
      'Each WS12-WS16 slice registers only its own variants in a slice-owned explicit registry; the frozen 14-variant default registry is never mutated.',
      'WS7 uses createModuleRegistry for its 5 variants; WS8 extends the default registry to 19; WS17 reconciles all 35 in one reviewed registry and catalog while keeping the default at 14.',
      'Unknown, duplicate, prototype-shadowing, out-of-scope or unregistered module ids are refused with descriptive codes.'
    ])
  }),
  schema: Object.freeze({
    summary:
      'WS5 closed typed schemas validate spec v2 fields and module-level props; repeatable collections use objectList with nested closed fields.',
    rules: Object.freeze([
      'Supported field types remain the WS5 set: text, textArray, email, contactForm, boolean, enum and objectList; typed schema version stays 1.',
      'Built-in/spec-bound variants derive props from closed spec fields only and refuse module-level props; module-props variants declare a closed object schema validated by validateSchemaValue.',
      'Every text field has safe-text validation and bounded sizes; every repeatable list has minItems/maxItems; unknown fields and unlisted enum values are refused.',
      'Structured errors carry code, message, path, field, page, moduleIndex, moduleId and optional hint; secret-like values are redacted and never echoed.',
      'Site spec remains explicit version 2 with the frozen WS2 fields plus optional module key and props; legacy v1 stays on the unchanged legacy renderer.'
    ])
  }),
  assets: Object.freeze({
    summary:
      'The uploaded/remote asset pipeline stays disabled; all visual media in M3 is CSS-only local responsive framing unless an owner-approved asset contract later enables licensed media.',
    rules: Object.freeze([
      'Frozen WS2 ASSET_RULES stays enabled false; WS3 admitAssets keeps refusing with assets_disabled; no remote origin, url(), img, picture, script or inline style is emitted.',
      'WS4 renderMedia CSS-only frames carry role=region, aria-label from required alt text and optional label/caption; WS6/WS8/WS9 local asset records keep remote false, src null and file null.',
      'Every future media item includes accessible alt text; trust, gallery, team and blog media also declare explicit rights permission metadata.',
      'Any future licensed media must use content-addressed /assets/ paths, digest matches and owner-approved asset pipeline changes; M3 does not enable it.',
      'No provider call, upload, browser fetch or external request is needed for validation, composition or tests.'
    ])
  }),
  tests: Object.freeze({
    summary:
      'Tests mirror src/<area> as test/<area>, stay zero-dependency pure ESM for core modules with Node-only adapters, and are discovered by node --test.',
    rules: Object.freeze([
      'Pure core modules import no node:* built-ins, DOM globals, dynamic imports or network calls; CLI/demo/repository Node adapters stay separate and import the pure entry point.',
      'Every slice provides src/<area>/index.mjs, README.md and at least one test/<area>/*.test.mjs suite; fixtures live under src or test slice directories and are deterministic.',
      'Both presets are represented in fixtures (fieldnote light comfortable and signal dark compact); positive, refusal, callback-isolation, stale/substituted evidence and deterministic-output cases are required.',
      'Every page is validated with WS3 validateRenderedHtml and WS2 validateScopedCss; interaction tests cover keyboard/focus/reduced-motion/touch targets without Playwright in the package suite.',
      'Browser evidence remains opt-in/committed evidence separate from the zero-install package test job; no Playwright browser is required by npm --prefix packages/site-spec test.'
    ])
  })
});

// Exact minimal proposal for the wiring stream. WS11 edits no shared file.
export const WS11_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the WS11 pure confirmation slice from the package source entry point after the existing WS10 export.',
    before: "export * from './ws10-independent/index.mjs';\n",
    after: "export * from './ws10-independent/index.mjs';\nexport * from './ws11-confirm/index.mjs';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS11 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws10": "./src/ws10-independent/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws5": "node ./src/ws5-implement/demo.mjs",',
      '    "ws6": "node ./src/ws6-implement/cli.mjs",',
      '    "ws7": "node ./src/ws7-implement/cli.mjs",',
      '    "ws8": "node ./src/ws8-implement/cli.mjs",',
      '    "ws9": "node ./src/ws9-compose/cli.mjs",',
      '    "ws10": "node ./src/ws10-independent/cli.mjs"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws10": "./src/ws10-independent/index.mjs",',
      '    "./ws11": "./src/ws11-confirm/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws5": "node ./src/ws5-implement/demo.mjs",',
      '    "ws6": "node ./src/ws6-implement/cli.mjs",',
      '    "ws7": "node ./src/ws7-implement/cli.mjs",',
      '    "ws8": "node ./src/ws8-implement/cli.mjs",',
      '    "ws9": "node ./src/ws9-compose/cli.mjs",',
      '    "ws10": "node ./src/ws10-independent/cli.mjs",',
      '    "ws11": "node ./src/ws11-confirm/cli.mjs"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what:
      'The existing site-spec job runs npm test (node --test) in packages/site-spec, so test/ws11-confirm/*.test.mjs is discovered automatically.',
    before: null,
    after: null
  })
]);

export const WS11_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws11-ci-integration',
  version: 1,
  workflow: '.github/workflows/test.yml',
  job: 'site-spec',
  workingDirectory: 'packages/site-spec',
  packageTestScript: 'node --test',
  discoveredTestGlob: 'packages/site-spec/test/ws11-confirm/*.test.mjs',
  ciEditRequired: false,
  note:
    'The existing site-spec CI job runs the zero-install package suite; WS11 tests are discovered without a workflow edit. The M3 milestone remains offline and does not alter hosted behavior.'
});

export const WS11_CONTRACT = Object.freeze({
  schema: WS11_SCHEMA,
  version: WS11_VERSION,
  date: WS11_RECORD_DATE,
  hub: WS11_HUB_ISSUE,
  repository: WS11_REPOSITORY,
  status: 'implemented-confirmation-slice-plan-blocked-pending-m2-acceptance',
  requirement:
    'Confirm accepted versions, registry/schema/asset/test conventions and first 10 variants from M2; assign nonoverlapping paths and design specs, record final original appearance direction and catalog completion matrix. Owner approves scoped plan.',
  scope: WS11_PLAN_SCOPE,
  totals: Object.freeze({
    foundationVariants: WS11_FOUNDATION_VARIANT_COUNT,
    plannedVariants: WS11_PLANNED_VARIANT_COUNT,
    totalVariants: WS11_TOTAL_VARIANT_COUNT,
    totalFamilies: WS11_TOTAL_FAMILY_COUNT
  }),
  appearanceDirection: WS11_APPEARANCE_DIRECTION,
  conventions: WS11_CONVENTIONS,
  streamPaths: WS11_STREAM_PATHS,
  streamOrder: WS11_STREAM_ORDER,
  commonStreamRules: WS11_COMMON_STREAM_RULES,
  streamAcceptance: WS11_STREAM_ACCEPTANCE,
  boundaries: Object.freeze({
    ownedGlobs: WS11_OWNED_GLOBS,
    sharedFilesEdited: false,
    runtimeChanges: Object.freeze([]),
    productionBehaviorChanged: false,
    providerCalls: Object.freeze([]),
    networkRequired: false,
    secondPublishingStack: false,
    canSelfApprove: false,
    note:
      'WS11 confirms the M2 baseline and records the owner-pending M3 scoped plan. It adds no route, Worker import, Wrangler key, binding, migration, dependency or release-matrix change and never records owner approval itself.'
  })
});

export const WS11_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws11-dependencies',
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
    'ws9-compose@1',
    'ws10-independent@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./cli.mjs', './demo.mjs', './repository.mjs']),
  networkRequired: false,
  publicationBoundary:
    'Offline confirmation and plan verification only; no route, Worker import, Wrangler key, binding, migration, provider call, release-matrix or production change and no second publishing path.'
});
