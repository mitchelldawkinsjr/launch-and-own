// WS2 contract metadata, privacy/provenance boundaries and authoring standards
// (hub #313, work thread #317).
//
// Contract definition only: no route, Worker, Wrangler key, migration, provider
// call, release-matrix change or shared-file edit. No implementation is
// authorized until the milestone contract is owner-approved.

export const CONTRACT_VERSION = 1;
export const CONTRACT_DATE = '2026-12-30';
export const HUB_ISSUE = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
export const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/317';
export const STATUS = 'proposed-awaiting-owner-approval';
export const MILESTONE = 'M0 WS2-DEFINE — original visual direction, semantic tokens, module IDs, site-spec versioning, route/asset rules, fixtures, authoring standards, privacy/provenance and scoped CSS/instance IDs';

export const SCOPE = Object.freeze({
  own: Object.freeze([
    'src/ws2-define/**',
    'tests/ws2-define-check.mjs',
    'tests/fixtures/ws2-define/**',
    'docs/contracts/WS2-DEFINE.md'
  ]),
  notTouched: Object.freeze([
    'README.md',
    'AGENTS.md',
    'package.json',
    'docs/README.md',
    '.github/workflows/test.yml',
    'onboarding/wrangler.jsonc',
    'onboarding/worker.mjs',
    'distribution/release-matrix.json',
    'site/render-site.mjs',
    'site/render-site-bundle.mjs',
    'src/ws1-read/baseline.mjs',
    'docs/contracts/WS1-READ.md',
    'src/ws1-baseline/inventory.mjs',
    'docs/contracts/WS1-BASELINE.md',
    'docs/contracts/WS2-PROVISIONING.md',
    'docs/contracts/WS3-SECURITY.md'
  ]),
  status: 'contract definition only; no renderer, route, config, migration, scope or availability change'
});

export const PRIVACY_CONTRACT = Object.freeze({
  schema: 'launch-and-own/design-privacy',
  version: 1,
  dataMinimisation: Object.freeze([
    'The v2 site spec contains only public business copy (name, tagline, about, services) and an optional public business contactEmail.',
    'No customer submissions, passwords, provider tokens, owner/account ids, billing data, IP addresses or analytics identifiers are accepted in a site spec.',
    'No generated design code sets cookies, localStorage, sessionStorage, IndexedDB or fingerprinting.',
    'No remote fonts, images, stylesheets, scripts or tracking pixels are loaded by design tokens/modules.',
    'Contact form fields and retention remain owned by the existing customer-owned form contract; design modules only render the validated attachment.'
  ]),
  scopeKey: Object.freeze({
    rule:
      'Instance IDs derive from an opaque runtime scopeKey (for example site:<id> or job:<id>) and slot/module ' +
      'via SHA-256; the scopeKey itself is never emitted in HTML/CSS.',
    forbid: Object.freeze([
      'email addresses',
      'customer names or free text',
      'provider tokens or secrets',
      'uppercase or whitespace'
    ])
  }),
  externalRequests: Object.freeze({
    default: Object.freeze([]),
    analytics: Object.freeze(['https://static.cloudflareinsights.com', 'https://cloudflareinsights.com']),
    contactForm: Object.freeze(['https://challenges.cloudflare.com', '<validated https://*.workers.dev workerUrl>']),
    note:
      'Only the existing launch analytics beacon and validated contact form origins are allowed, under ' +
      'the existing contracts. Design tokens/modules add no external origin.'
  }),
  fixtures: Object.freeze({
    rule:
      'Fixtures use fictional businesses, .example/.example.com contact addresses and no real personal ' +
      'data, tokens or secrets. Any future captured screenshot/sample must be owner-disposable and redacted.'
  }),
  note:
    'Privacy boundaries are contract-level. Live data collection, retention and consent for analytics/forms ' +
    'remain owned by the existing #89 form contract and Domain/OAuth review.'
});

export const AUTHORING_STANDARDS = Object.freeze({
  version: 1,
  content: Object.freeze([
    Object.freeze({
      id: 'plain-text-only',
      rule: 'Author plain text in the v2 fields; no HTML, Markdown, script, CSS, classes, URLs or template syntax.',
      enforcement: 'validateSiteSpecV2 rejects unknown fields/types; renderer escapes all text (WS3 contract).'
    }),
    Object.freeze({
      id: 'bounded-copy',
      rule: 'name 1-80 chars; tagline <=140; about <=650; services 1-6 items <=85 chars each; contactEmail <=254 and valid or blank.',
      enforcement: 'validateSiteSpecV2 limits mirror the legacy renderer and fixtures are checked.'
    }),
    Object.freeze({
      id: 'no-placeholder-copy',
      rule: 'Authoring fixtures and published drafts use real business copy, not lorem ipsum or fake placeholder services.',
      enforcement: 'Fixture review and authoring checklist; renderer fallbacks are legacy-only.'
    }),
    Object.freeze({
      id: 'contact-email-public',
      rule: 'Only a public business contact address belongs in contactEmail; never a personal private address or secret.',
      enforcement: 'Privacy contract and fixture scan; rendered only as escaped mailto or validated form.'
    })
  ]),
  structure: Object.freeze([
    Object.freeze({
      id: 'explicit-v2',
      rule: 'New design specs must include version: 2, preset, modules and (for multi-page) explicit page placement.',
      enforcement: 'classifySiteSpecVersion + validateSiteSpecV2.'
    }),
    Object.freeze({
      id: 'required-shell',
      rule: 'Every page composition starts with exactly one header module and ends with exactly one footer module.',
      enforcement: 'validateSiteSpecV2 required_shell_count/header_must_be_first/footer_must_be_last.'
    }),
    Object.freeze({
      id: 'single-hero',
      rule: 'At most one hero module per page and it is the first content module; one h1 per page.',
      enforcement: 'validateSiteSpecV2 hero_must_be_first_content/duplicate_module_family_on_page.'
    }),
    Object.freeze({
      id: 'ordered-content',
      rule: 'Hero first, optional CTA after hero and before contact, contact last content module; max 6 content modules per page, 12 entries total.',
      enforcement: 'validateSiteSpecV2 order and count checks.'
    }),
    Object.freeze({
      id: 'supported-variants',
      rule: 'Only module family.variant IDs published in the catalog and supported by the selected preset may be used.',
      enforcement: 'validateSiteSpecV2 unknown_module_id/module_not_supported_by_preset.'
    }),
    Object.freeze({
      id: 'complete-multipage',
      rule: 'Multi-page specs provide at least one content module for each of index/about/services/contact and only emit allowlisted files.',
      enforcement: 'validateSiteSpecV2 missing_page_content + ROUTE_RULES.'
    })
  ]),
  visual: Object.freeze([
    Object.freeze({
      id: 'tokens-only',
      rule: 'Modules consume semantic var(--lo-*) tokens; no raw colors, arbitrary CSS values, inline styles or external styles.',
      enforcement: 'validateScopedCss raw_color_outside_tokens/non_token_var; token contract.'
    }),
    Object.freeze({
      id: 'contrast-aa',
      rule: 'Every preset + color mode meets the listed WCAG 2.2 AA contrast pairs (4.5:1 text, 3:1 UI/focus).',
      enforcement: 'evaluateContrast checked for every preset/mode/density.'
    }),
    Object.freeze({
      id: 'motion-restraint',
      rule: 'Use only short token durations; honor prefers-reduced-motion with 0ms/linear; no autoplay, infinite or scroll-jacking motion.',
      enforcement: 'MOTION_SAFETY + scoped CSS review.'
    }),
    Object.freeze({
      id: 'density-accessibility',
      rule: 'Both densities keep touchTarget >=44px and controlHeight >=40px.',
      enforcement: 'DENSITY_TOKENS and token type checks.'
    }),
    Object.freeze({
      id: 'scoped-css',
      rule: 'All CSS is inline and scoped to [data-lo-scope="lo-<12 hex>"]; deterministic instance IDs from opaque scopeKey + slot + moduleId.',
      enforcement: 'deriveInstanceId/validateScopedCss + fixture checks.'
    })
  ]),
  accessibility: Object.freeze([
    Object.freeze({
      id: 'semantic-landmarks',
      rule: 'Header/main/footer landmarks, nav aria-label, lang, viewport, title and meta description are required in rendered HTML (WS3 render contract).',
      enforcement: 'Authoring checklist + existing renderer regression gate.'
    }),
    Object.freeze({
      id: 'focus-visible',
      rule: 'Interactive elements show a visible focus ring using focus.ring token; no outline removal without replacement.',
      enforcement: 'Scoped CSS review and contrast pair focus.ring/surface.*.'
    }),
    Object.freeze({
      id: 'heading-order',
      rule: 'One h1 (hero), section h2, card/subheading h3; no skipped levels.',
      enforcement: 'Module family catalog bindings + WS3 render contract.'
    }),
    Object.freeze({
      id: 'descriptive-links',
      rule: 'Link and button text describes the destination/action; avoid "click here" or icon-only unlabeled controls.',
      enforcement: 'Authoring review checklist.'
    })
  ]),
  routesAndAssets: Object.freeze([
    Object.freeze({
      id: 'route-allowlist',
      rule: 'Only allowlisted public paths and URL aliases; single-page emits public/index.html; multi-page emits the four fixed files.',
      enforcement: 'ROUTE_RULES + classifyOutputPath.'
    }),
    Object.freeze({
      id: 'no-assets-yet',
      rule: 'M0/M1 generated designs have no uploaded/remote assets, no remote fonts, no CSS @import/url(); system fonts only.',
      enforcement: 'ASSET_RULES enabled:false + CSP contract + scoped CSS validator.'
    })
  ]),
  privacyAndProvenance: Object.freeze([
    Object.freeze({
      id: 'no-secrets-in-spec',
      rule: 'Never place tokens, keys, passwords, owner ids or personal submissions in a site spec, fixture, scopeKey or provenance.',
      enforcement: 'Fixture secret scan + privacy contract + scope key validation.'
    }),
    Object.freeze({
      id: 'provenance-excludes-copy',
      rule: 'Provenance binds the exact spec digest and selected preset/mode/density/modules without repeating customer copy, email or scopeKey.',
      enforcement: 'buildProvenance + provenance fixture + digest check.'
    }),
    Object.freeze({
      id: 'explicit-provenance',
      rule: 'Every rendered artifact exposes its provenance descriptor/digest alongside preview/approval metadata; it is not approval itself.',
      enforcement: 'PROVENANCE_CONTRACT + buildProvenance.'
    })
  ])
});

export const AUTHORING_RULE_IDS = Object.freeze(
  Object.values(AUTHORING_STANDARDS)
    .filter(value => Array.isArray(value))
    .flatMap(rules => rules.map(rule => rule.id))
);

export const REVIEW_CHECKLIST = Object.freeze([
  Object.freeze({ id: 'two-distinct-presets', requirement: 'Two distinct original presets with light/dark color modes', evidence: 'PRESETS, PALETTES, evaluateContrast' }),
  Object.freeze({ id: 'semantic-tokens', requirement: 'Semantic tokens cover surfaces, contrast, spacing, type, motion, radius, density', evidence: 'TOKEN_DEFINITIONS, resolveTokens' }),
  Object.freeze({ id: 'module-ids', requirement: 'Stable module family/variant IDs and preset support', evidence: 'MODULE_FAMILIES, MODULE_VARIANTS' }),
  Object.freeze({ id: 'site-spec-versioning', requirement: 'Explicit v1 legacy / v2 design version dispatch', evidence: 'classifySiteSpecVersion, VERSION_DISPATCH_RULES' }),
  Object.freeze({ id: 'route-asset-rules', requirement: 'Fixed route allowlist and disabled asset pipeline with explicit future rules', evidence: 'ROUTE_RULES, ASSET_RULES, classifyOutputPath' }),
  Object.freeze({ id: 'fixtures', requirement: 'Authoring fixtures per preset, legacy fixture, resolved tokens, scope IDs, provenance and scoped CSS', evidence: 'tests/fixtures/ws2-define/**' }),
  Object.freeze({ id: 'authoring-standards', requirement: 'Content, structure, visual, accessibility, route/asset and privacy/provenance standards', evidence: 'AUTHORING_STANDARDS' }),
  Object.freeze({ id: 'privacy-provenance', requirement: 'Data minimisation, opaque scope keys and provenance digest exclusions', evidence: 'PRIVACY_CONTRACT, PROVENANCE_CONTRACT, buildProvenance' }),
  Object.freeze({ id: 'scoped-css-instance-ids', requirement: 'Deterministic instance IDs and scoped CSS-only validation', evidence: 'deriveInstanceId, validateScopedCss, SCOPED_CSS_RULES' }),
  Object.freeze({ id: 'no-shared-edits', requirement: 'No shared files/routes/config/migrations/release matrix changed', evidence: 'SCOPE.notTouched + purity test + diff review' }),
  Object.freeze({ id: 'owner-approval-gate', requirement: 'Contract remains proposed until owner approval; WS3 owns typed validation/render/export', evidence: 'STATUS + docs/contracts/WS2-DEFINE.md' })
]);
