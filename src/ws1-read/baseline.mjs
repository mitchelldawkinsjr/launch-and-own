// WS1-READ: read-only baseline of the current site spec, renderers, import/export
// and preview boundaries, plus the M0 architecture decision record for the
// next generated-site workstreams (hub #313).
//
// This module is evidence and a decision proposal. It is pure data/helpers: it
// calls no provider, reads no credential, binds no route and changes no runtime
// behavior. Existing deployment availability remains governed by
// distribution/release-matrix.json and the #237 contracts.
//
// Verification: node --test tests/ws1-read-check.mjs

export const BASELINE_VERSION = 1;
export const BASELINE_DATE = '2026-12-30';
export const BASELINE_COMMIT = '89662262647e9e789962333600bd0f77e4693d28';
export const HUB_ISSUE = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
export const EVIDENCE_FIXTURE = 'tests/fixtures/ws1-read/baseline-evidence.json';
export const REPRESENTATIVE_FIXTURE = 'tests/fixtures/ws1-read/willow-studio-export.json';
export const REPRESENTATIVE_INPUT = 'examples/willow-studio.json';

export const SCOPE = Object.freeze({
  own: Object.freeze([
    'src/ws1-read/**',
    'tests/ws1-read-check.mjs',
    'tests/fixtures/ws1-read/**',
    'docs/contracts/WS1-READ.md'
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
    'src/ws1-baseline/inventory.mjs',
    'docs/contracts/WS1-BASELINE.md',
    'docs/contracts/WS2-PROVISIONING.md',
    'docs/contracts/WS3-SECURITY.md'
  ]),
  status: 'baseline + proposed ADR; no implementation, route, config, migration, scope or availability change'
});

// ---------------------------------------------------------------------------
// 1. Site spec
// ---------------------------------------------------------------------------

export const SITE_SPEC = Object.freeze({
  canonical: Object.freeze({
    module: 'site/render-site.mjs',
    exports: Object.freeze(['normalizeSite', 'renderSite']),
    versionField: null,
    versioned: false,
    note:
      'There is no site-spec version field today. normalizeSite() rebuilds a plain object with six ' +
      'known fields and silently drops unknown keys such as layout.'
  }),
  fields: Object.freeze([
    Object.freeze({
      name: 'name', required: true, type: 'string', maxChars: 80,
      normalization: 'trim and collapse internal whitespace',
      source: 'customer input or business/website name form field'
    }),
    Object.freeze({
      name: 'tagline', required: false, type: 'string', maxChars: 140,
      defaultValue: 'A welcoming place to discover what we do',
      alias: Object.freeze({ from: 'headline', in: 'MCP bridge site_spec and update changes' })
    }),
    Object.freeze({
      name: 'about', required: false, type: 'string', maxChars: 650,
      defaultValue: "We're glad you're here. Explore our services and get in touch to learn more."
    }),
    Object.freeze({
      name: 'services', required: false, type: 'array<string>|string', maxItems: 6,
      itemMaxChars: 85, input: 'array of strings or newline-separated string; blank items removed',
      renderFallbackSinglePage: Object.freeze(['Friendly service', 'Practical solutions', 'A personal approach']),
      renderFallbackMultiPage: Object.freeze(['Ask about our services'])
    }),
    Object.freeze({
      name: 'theme', required: false, type: 'enum', defaultValue: 'ocean',
      values: Object.freeze(['ocean', 'forest', 'sunset', 'graphite'])
    }),
    Object.freeze({
      name: 'contactEmail', required: false, type: 'string', maxChars: 254,
      normalized: 'trim/collapse then regex ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,63}$',
      renderedAs: 'mailto link only when non-empty and valid; otherwise safe contact placeholder'
    })
  ]),
  layouts: Object.freeze([
    Object.freeze({
      id: 'single-page', default: true, module: 'site/render-site.mjs',
      outputs: Object.freeze(['public/index.html']),
      contactFormSupported: true,
      hostedOnboardingSupported: true
    }),
    Object.freeze({
      id: 'multi-page', optIn: "site.layout === 'multi-page'",
      module: 'site/render-site-bundle.mjs',
      outputs: Object.freeze([
        'public/index.html', 'public/about/index.html',
        'public/services/index.html', 'public/contact/index.html'
      ]),
      contactFormSupported: false,
      hostedOnboardingSupported: false,
      hostedReason:
        'pipeline/provision-site.mjs rejects approved multi-page bundles; onboarding worker /preview ' +
        'and launch-jobs approvalSnapshot render single-page only; site-update/imported-edit reject multi-page.'
    })
  ]),
  bridgeSiteSpec: Object.freeze({
    source: 'integration/tool-contract.mjs',
    schemaTool: 'integration/mcp-jsonrpc.mjs',
    mapping: 'site_spec.headline -> renderSite.tagline via integration/site-draft-store.mjs and onboarding/bridge-draft-review.mjs',
    required: Object.freeze(['name', 'headline', 'about', 'services']),
    optional: Object.freeze(['contactEmail', 'theme']),
    limits: Object.freeze({
      name: 120, headline: 180, about: 12000, services: 6, serviceItem: 180, contactEmail: 254
    }),
    themes: Object.freeze(['ocean', 'forest', 'sunset', 'graphite']),
    note:
      'Bridge limits are larger than renderer limits (80/140/650/85). Oversized specs fail only when ' +
      'the draft store or onboarding review calls normalizeSite/renderSite.'
  }),
  aiDraft: Object.freeze({
    source: 'site/draft-site.mjs',
    schema: 'SITE_DRAFT_SCHEMA',
    fields: Object.freeze({ tagline: 140, about: 650, services: 6, serviceItem: 85 }),
    boundary:
      'Model returns only tagline/about/services; name, theme and contactEmail always come from the customer.'
  }),
  managedConfig: Object.freeze({
    source: 'pipeline/managed-site-config.mjs',
    path: '.launch-and-own/site-config.json',
    schema: 'launch-and-own/site-config',
    version: 1,
    exactKeys: Object.freeze(['name', 'tagline', 'about', 'services', 'theme', 'contactEmail']),
    editableKeys: Object.freeze(['tagline', 'about', 'services', 'theme', 'contactEmail']),
    maxHtmlBytes: 131072,
    maxConfigBytes: 16384,
    scope: 'generated one-page sites only; review-only sidecar, no provider writes'
  }),
  inputSurfaces: Object.freeze([
    Object.freeze({ id: 'onboarding-form', path: 'onboarding/worker.mjs', field: 'site' }),
    Object.freeze({ id: 'ai-draft', path: 'site/draft-site.mjs', field: 'draft' }),
    Object.freeze({ id: 'agent-bridge', path: 'integration/tool-contract.mjs', field: 'site_spec' }),
    Object.freeze({ id: 'local-export', path: 'scripts/export-preview.mjs', field: 'JSON brief file' }),
    Object.freeze({ id: 'managed-config', path: 'pipeline/managed-site-config.mjs', field: '.launch-and-own/site-config.json' }),
    Object.freeze({ id: 'operator-launch', path: 'pipeline/provision-site.mjs', field: 'customer JSON site' })
  ]),
  themeDuplication: Object.freeze([
    'site/render-site.mjs',
    'site/render-site-bundle.mjs',
    'site/draft-site.mjs',
    'onboarding/worker.mjs',
    'onboarding/site-update-flow.mjs',
    'integration/tool-contract.mjs',
    'integration/mcp-jsonrpc.mjs'
  ])
});

// ---------------------------------------------------------------------------
// 2. Renderers, consumers and approval/publication wiring
// ---------------------------------------------------------------------------

export const RENDER_PIPELINE = Object.freeze({
  modules: Object.freeze([
    Object.freeze({
      id: 'render-site', path: 'site/render-site.mjs',
      exports: Object.freeze(['normalizeSite', 'renderSite']),
      outputs: Object.freeze(['public/index.html']),
      runtime: Object.freeze(['node', 'worker']),
      imports: Object.freeze([]),
      deterministic: true,
      externalOrigins: Object.freeze({
        default: Object.freeze([
          'https://static.cloudflareinsights.com (CSP meta script-src)',
          'https://cloudflareinsights.com (CSP meta connect-src)'
        ]),
        contactForm: Object.freeze([
          'https://challenges.cloudflare.com (Turnstile script + frame)',
          'form-action set to the validated *.workers.dev workerUrl'
        ])
      }),
      contactForm: Object.freeze({
        workerUrlPattern: '^https://[a-z0-9-]+\\.[a-z0-9-]+\\.workers\\.dev$',
        sitekeyPattern: '^[A-Za-z0-9_-]{8,64}$',
        optional: true,
        invalidValueBehavior: 'ignored; output is byte-for-byte identical to the no-form render'
      }),
      tests: Object.freeze(['site/render-site.test.mjs'])
    }),
    Object.freeze({
      id: 'render-site-bundle', path: 'site/render-site-bundle.mjs',
      exports: Object.freeze(['BUNDLE_PATHS', 'renderSiteBundle', 'siteBundleApprovalSha256']),
      outputs: Object.freeze([
        'public/index.html', 'public/about/index.html',
        'public/services/index.html', 'public/contact/index.html'
      ]),
      runtime: Object.freeze(['node', 'worker']),
      imports: Object.freeze(['site/render-site.mjs']),
      deterministic: true,
      immutable: true,
      externalOrigins: Object.freeze(['https://static.cloudflareinsights.com (CSP meta)', 'https://cloudflareinsights.com (CSP meta)']),
      approvalDigest:
        'sha256(UTF-8 JSON.stringify(pages.map(([path, html]))) using crypto.subtle; binds every page path and byte',
      tests: Object.freeze(['site/render-site-bundle.test.mjs', 'pipeline/provision-multipage.test.mjs'])
    }),
    Object.freeze({
      id: 'draft-site', path: 'site/draft-site.mjs',
      exports: Object.freeze(['SITE_DRAFT_SCHEMA', 'aiDraftConfigured', 'draftSiteFromBrief']),
      runtime: Object.freeze(['worker']),
      imports: Object.freeze(['site/render-site.mjs']),
      deterministic: false,
      note: 'AI output is untrusted plain text only; validated by normalizeSite before render.',
      tests: Object.freeze(['site/draft-site.test.mjs'])
    }),
    Object.freeze({
      id: 'managed-site-config', path: 'pipeline/managed-site-config.mjs',
      exports: Object.freeze([
        'MANAGED_CONFIG_PATH', 'MANAGED_CONFIG_SCHEMA',
        'planManagedSiteSidecarMigration', 'planManagedSiteStructuredEdit'
      ]),
      runtime: Object.freeze(['node', 'worker']),
      imports: Object.freeze(['site/render-site.mjs']),
      tests: Object.freeze(['pipeline/managed-site-config.test.mjs'])
    })
  ]),
  consumers: Object.freeze([
    Object.freeze({ path: 'onboarding/worker.mjs', role: 'manual preview render, AI draft review and preview_html persistence', tests: Object.freeze(['onboarding/worker.test.mjs']) }),
    Object.freeze({ path: 'onboarding/launch-jobs.mjs', role: 'Worker selects approved_html then preview_html. approvalSnapshot uses stored HTML with renderSite fallback when absent and hashes target and selected HTML; rejects HTML > 32768 bytes', tests: Object.freeze(['onboarding/launch-jobs.test.mjs']) }),
    Object.freeze({ path: 'onboarding/bridge-draft-review.mjs', role: 'agent draft re-render and digest match before staging preview', tests: Object.freeze(['onboarding/bridge-draft-review.test.mjs']) }),
    Object.freeze({ path: 'integration/site-draft-store.mjs', role: 'previewDigestFromSpec hashes rendered HTML; memory draft store', tests: Object.freeze(['integration/site-draft-store.test.mjs']) }),
    Object.freeze({ path: 'integration/d1-site-draft-store.mjs', role: 'D1 draft store reuses previewDigestFromSpec', tests: Object.freeze(['integration/site-draft-store.test.mjs']) }),
    Object.freeze({ path: 'pipeline/provision-site.mjs', role: 'applyWebsite renders approved files, multi-page digest check, GitHub/Pages writes', tests: Object.freeze(['pipeline/provision-site.test.mjs', 'pipeline/provision-multipage.test.mjs']) }),
    Object.freeze({ path: 'pipeline/launch-site.mjs', role: 'operator launch computes expected homepage SHA and verifies commit/live bytes', tests: Object.freeze(['pipeline/launch-site.test.mjs']) }),
    Object.freeze({ path: 'pipeline/propose-site-update.mjs', role: 'previewWebsiteUpdate renders exact HTML and sha256; PR-only update after approval', tests: Object.freeze(['pipeline/propose-site-update.test.mjs']) }),
    Object.freeze({ path: 'onboarding/site-update-flow.mjs', role: 'one-page maintenance editor re-renders with contactForm and binds sealed preview ticket', tests: Object.freeze(['onboarding/site-update-flow.test.mjs']) }),
    Object.freeze({ path: 'site/seo-review-proposal.mjs', role: 'read-only SEO proposal renders generated one-page/multi-page current HTML', tests: Object.freeze(['site/seo-review-proposal.test.mjs']) }),
    Object.freeze({ path: 'site/redirect-review-proposal.mjs', role: 'read-only redirect proposal assumes the four generated routes', tests: Object.freeze(['site/redirect-review-proposal.test.mjs']) }),
    Object.freeze({ path: 'scripts/export-preview.mjs', role: 'local preview export and manifest', tests: Object.freeze(['scripts/preview.test.mjs']) }),
    Object.freeze({ path: 'scripts/serve-preview.mjs', role: 'loopback preview server with fixed four-route map', tests: Object.freeze(['scripts/preview.test.mjs']) })
  ]),
  publicationInvariants: Object.freeze([
    'Generated preview bytes, approved bytes and deployed repository HTML are the same renderer output.',
    'Cloudflare Pages new projects use build_command "" and destination_dir "public"; GitHub content is static HTML.',
    'Approved ZIP launches use approved.files + pinImportedCommit (one atomic commit); generated launches use pinApprovedCommit / initializePages.',
    'Verification binds the expected GitHub commit SHA and approved homepage/public bytes; multi-page approval digest binds all four pages.',
    'No route, binding or migration is added by this baseline.'
  ])
});

// ---------------------------------------------------------------------------
// 3. Import and export boundaries
// ---------------------------------------------------------------------------

export const IMPORT_EXPORT = Object.freeze({
  generated: Object.freeze({
    inputs: Object.freeze([
      'onboarding/worker.mjs manual form and AI draft',
      'integration/tool-contract.mjs site_spec via MCP bridge draft handoff',
      'scripts/export-preview.mjs local JSON brief',
      'pipeline/managed-site-config.mjs canonical sidecar'
    ]),
    outputs: Object.freeze([
      'single-page public/index.html (or local index.html)',
      'multi-page public/{index,about/index,services/index,contact/index}.html',
      'local preview-manifest.json format launch-and-own-local-preview-v1'
    ])
  }),
  zipImport: Object.freeze({
    chain: Object.freeze([
      Object.freeze({ path: 'onboarding/worker.mjs', role: 'POST /upload receives multipart ZIP, stages R2 artifact and launch row' }),
      Object.freeze({ path: 'onboarding/website-zip.mjs', role: 'bounded ZIP parser, safe path/content-type rules, extractWebsiteZip' }),
      Object.freeze({ path: 'onboarding/zip-artifacts.mjs', role: 'R2 draft/approved manifest + bytes with digest verification' }),
      Object.freeze({ path: 'imported/intelligence.mjs', role: 'inspectSite classification, serveReady checks, editable file kinds' }),
      Object.freeze({ path: 'onboarding/import-report.mjs', role: 'plain-language compatibility report markup' }),
      Object.freeze({ path: 'onboarding/zip-preview-access.mjs', role: 'origin-bound sealed preview ticket, 15-minute lifetime cap' }),
      Object.freeze({ path: 'onboarding/zip-preview-worker.mjs', role: 'separate preview Worker serving staged files with sandbox CSP' }),
      Object.freeze({ path: 'pipeline/provision-imported-site.mjs', role: 'pinImportedCommit writes approved files under public/ as one atomic commit' })
    ]),
    limits: Object.freeze({
      maxZipBytes: 6291456,
      maxSiteBytes: 8388608,
      maxFileBytes: 2097152,
      maxSiteFiles: 128,
      maxEntryNames: 240,
      manifestBytes: 65536,
      rejectedNames: Object.freeze(['functions', '_worker.js', '_headers', '_redirects', '_routes.json', 'wrangler.json', 'wrangler.jsonc', 'wrangler.toml'])
    }),
    contracts: Object.freeze(['docs/contracts/IMPORTED_SITE_CONTRACTS.md'])
  }),
  importedEditing: Object.freeze({
    modules: Object.freeze([
      Object.freeze({ path: 'imported/intelligence.mjs', exports: Object.freeze(['inspectSite', 'structuralPath', 'isRefusedPath', 'missingLocalPaths']) }),
      Object.freeze({ path: 'imported/edits.mjs', exports: Object.freeze(['parseModelOutput', 'validateEdits', 'validatePageSnapshot']) }),
      Object.freeze({ path: 'imported/preview.mjs', exports: Object.freeze(['artifactDigest', 'treeDigest', 'isolatePreview', 'previewCredentialKeys', 'scriptFreePreviewHeaders', 'previewResponse']) }),
      Object.freeze({ path: 'imported/pull-request.mjs', exports: Object.freeze(['proposeImportedPullRequest', 'readImportedPullRequest']) }),
      Object.freeze({ path: 'imported/approval.mjs', exports: Object.freeze(['bindApproval']) }),
      Object.freeze({ path: 'assistant/edit-flow.mjs', exports: Object.freeze(['editRoute']) })
    ]),
    editKinds: Object.freeze(['text', 'link', 'business_info', 'css_color', 'page_snapshot']),
    limits: Object.freeze({ maxEdits: 10, maxFiles: 5, maxFindReplaceChars: 2000, maxResultingFileBytes: 2097152, approvalLifetimeSeconds: 900 }),
    sourceProjectDetection:
      'Union config (vite/webpack/rollup/astro/svelte/remix/next/nuxt), package.json, tsconfig, JSX/TSX/Vue/Svelte/TS and bare imports classify a source_project (not built or editable).'
  })
});

// ---------------------------------------------------------------------------
// 4. Preview boundaries
// ---------------------------------------------------------------------------

export const PREVIEW_BOUNDARIES = Object.freeze([
  Object.freeze({
    id: 'local-export-preview',
    entry: 'scripts/export-preview.mjs + scripts/serve-preview.mjs',
    origin: 'loopback 127.0.0.1 only; refuses non-loopback binding',
    serves: 'generated single-page or four-page HTML and preview-manifest.json on disk',
    routes: Object.freeze(['/', '/index.html', '/about/', '/about/index.html', '/services/', '/services/index.html', '/contact/', '/contact/index.html']),
    headers: 'Cache-Control no-store; X-Content-Type-Options nosniff; Referrer-Policy no-referrer; CSP default-src none; style-src unsafe-inline; frame-ancestors none; base-uri none; form-action none',
    credentials: 'none; loopback static files only, no provider calls or tokens',
    filesystem:
      'refuses existing output directory, symlinks and non-regular files, files > 200000 bytes, unknown routes and non-GET/HEAD',
    approvalBinding: 'manifest records page SHA-256 and approvedBundleSha256, but is explicitly not approval or deployment',
    tests: Object.freeze(['scripts/preview.test.mjs', 'scripts/beta-rehearsal.test.mjs', 'scripts/beta-rehearsal.mjs'])
  }),
  Object.freeze({
    id: 'onboarding-generated-preview',
    entry: 'onboarding/worker.mjs GET /site-preview?id=..., POST /preview, /review',
    origin: 'same onboarding origin (onboard.360web.cloud); session cookie and owner/account fencing',
    serves: 'renderSite(site) stored as onboarding_launches.preview_html and re-read via approvalSnapshot',
    headers: 'onboarding textHeaders CSP default-src none; style-src unsafe-inline; script-src Cloudflare insights; connect-src self+insights; form-action self',
    credentials: 'owner session cookie and provider grants stay server-side; stored preview_html contains no credentials',
    approvalBinding: 'server-side approval snapshot digest over launch id, owner/account, plan_json and exact HTML; preview_html cleared on approval',
    limits: 'approvalSnapshot rejects HTML > 32768 bytes; single-page only',
    tests: Object.freeze(['onboarding/worker.test.mjs', 'onboarding/launch-jobs.test.mjs', 'onboarding/bridge-draft-review.test.mjs'])
  }),
  Object.freeze({
    id: 'zip-private-preview',
    entry: 'onboarding/zip-preview-access.mjs + onboarding/zip-preview-worker.mjs',
    origin: 'separate preview host derived from ZIP_PREVIEW_DOMAIN; never equal to or under the onboarding host',
    serves: 'exact staged R2 ZIP files with path resolution and 404.html/index.html fallback rules',
    headers:
      'private no-store; noindex; DENY frame; same-origin COOP/CORP; sandbox CSP; bundled mode script-src none; interactive mode requires explicit externalAssets claim and typed checkbox',
    credentials:
      'ticket cookie only, HttpOnly Secure SameSite=Lax, sealed with purpose-specific ZIP_PREVIEW_KEY, AAD bound to origin, 15-minute cap; preview Worker receives no provider tokens',
    approvalBinding: 'draft vs approved stage in R2 manifest; approval snapshot binds artifact digest/file list',
    tests: Object.freeze(['onboarding/website-zip.test.mjs', 'onboarding/zip-preview-access.test.mjs'])
  }),
  Object.freeze({
    id: 'imported-isolated-preview',
    entry: 'imported/preview.mjs used by onboarding/imported-edit-flow.mjs and assistant/edit-flow.mjs',
    origin: 'in-process isolatePreview record with origin isolated-preview and credentialsIncluded false; exact-file response helper',
    serves: 'only validated proposed trees in memory; previewResponse serves exact file match and rejects .. or backslash',
    headers: 'SCRIPT_FREE_SITE_CSP: sandbox allow-same-origin; default-src none; script-src none; style-src self unsafe-inline; img/font self data blob; connect-src none; frame-ancestors none by default',
    credentials: 'previewCredentialKeys scans for secret-like keys; no credentials included',
    approvalBinding: 'proposalDigest + artifactDigest + owner/repo/base binding; single-use approvalId; 15-minute expiry',
    tests: Object.freeze(['imported/edits.test.mjs', 'assistant/edit-flow.test.mjs', 'onboarding/imported-edit-flow.test.mjs'])
  }),
  Object.freeze({
    id: 'assistant-imported-preview',
    entry: 'assistant/edit-flow.mjs + assistant/worker.mjs customer-owned runtime',
    origin: 'customer-owned assistant Worker; uses shared imported/preview.mjs, not a forked preview stack',
    serves: 'imported-site proposed files with script-free headers, frame-ancestors self in editor view',
    headers: 'SCRIPT_FREE_SITE_CSP from imported/preview.mjs; frame-ancestors self; private no-store; noindex; nosniff',
    credentials: 'customer-owned deployment; Launch & Own holds no durable assistant credential',
    approvalBinding: 'shared IMPORTED_SITE_CONTRACTS.md revision 2; App-level GitHub credentials stay in customer Worker',
    tests: Object.freeze(['assistant/edit-flow.test.mjs', 'tests/ws9-assistant/contract.test.mjs'])
  }),
  Object.freeze({
    id: 'pages-pr-preview-policy',
    entry: 'pipeline/pages-preview-policy.mjs + pipeline/pages-pr-preview.mjs + onboarding/toolkit-preview.mjs',
    origin: 'Cloudflare Pages preview URLs (public by default); module never returns previewUrl or claims Access protection',
    serves: 'read-only classification of preview_deployment_setting (none/off, all/unsafe, custom/scoped) and metadata verification',
    headers: 'read-only metadata inspection; never fetches or returns a preview URL, never asserts Access protection',
    credentials: 'requires active owner-scoped GitHub/Cloudflare grants supplied server-side; no credentials returned',
    approvalBinding:
      'new Pages projects created with preview_deployment_setting none; branch pushes fence on preview builds off; protected preview activation remains blocked_permission_or_plan',
    tests: Object.freeze(['pipeline/pages-preview-policy.test.mjs', 'pipeline/pages-pr-preview.test.mjs', 'pipeline/toolkit-preview-boundary.test.mjs'])
  }),
  Object.freeze({
    id: 'managed-site-update-preview',
    entry: 'pipeline/propose-site-update.mjs + onboarding/site-update-flow.mjs',
    origin: 'onboarding site-update-review route with sealed short-lived review ticket; exact HTML served with htmlPreviewHeaders CSP',
    serves: 'previewWebsiteUpdate exact HTML + sha256 and current main commit; editor only for generated one-page sites',
    headers: 'htmlPreviewHeaders: private no-store; DENY frame; nosniff; no-referrer; CSP default-src none; style-src unsafe-inline; base-uri none; form-action none; frame-ancestors none',
    credentials: 'sealed ticket only; provider tokens remain server-side and are never returned',
    approvalBinding:
      'sealed ticket binds owner, job, repositoryId, baseCommitSha, site and approvedHtmlSha256; 15-minute review lifetime; PR-only branch with expected head and commit verification',
    tests: Object.freeze(['pipeline/propose-site-update.test.mjs', 'onboarding/site-update-flow.test.mjs'])
  })
]);

// ---------------------------------------------------------------------------
// 5. Compatibility risks
// ---------------------------------------------------------------------------

export const COMPATIBILITY_RISKS = Object.freeze([
  Object.freeze({
    id: 'unversioned-site-spec',
    severity: 'high',
    summary: 'The generated site spec has no version field and normalizeSite silently drops unknown keys.',
    evidence: Object.freeze(['site/render-site.mjs', 'pipeline/managed-site-config.mjs']),
    impact:
      'New presets, module lists, color modes or asset fields would be discarded or would fail the strict ' +
      'managed-config exact-key check. Legacy stored plan_json must keep rendering identically.'
  }),
  Object.freeze({
    id: 'renderer-byte-coupling',
    severity: 'high',
    summary: 'Stored approval snapshots preserve selected bytes while managed updates regenerate HTML.',
    evidence: Object.freeze([
      'site/render-site.mjs', 'onboarding/launch-jobs.mjs', 'pipeline/provision-site.mjs',
      'pipeline/managed-site-config.mjs', 'pipeline/propose-site-update.mjs', 'scripts/export-preview.mjs'
    ]),
    impact:
      'A renderer change leaves the digest of stored HTML and an unchanged target intact. ' +
      'Fallback rendering can change the digest when both snapshots are absent. Managed updates regenerate HTML ' +
      'and may fail exact current-homepage comparison. Preserve legacy renderer dispatch for stored specs.'
  }),
  Object.freeze({
    id: 'approval-html-32k-cap',
    severity: 'medium',
    summary: 'onboarding approvalSnapshot rejects generated HTML larger than 32768 bytes.',
    evidence: Object.freeze(['onboarding/launch-jobs.mjs']),
    impact:
      'Larger design systems with inline tokens, more modules or embedded data can exceed the cap and fail ' +
      'hosted approval. Keep generated single-page HTML under the cap or version the cap with owner approval.'
  }),
  Object.freeze({
    id: 'multi-page-not-in-hosted-onboarding',
    severity: 'high',
    summary: 'Hosted onboarding preview, approval and update flows are single-page only; multi-page exists only in operator/export paths.',
    evidence: Object.freeze([
      'onboarding/worker.mjs', 'onboarding/launch-jobs.mjs', 'pipeline/provision-site.mjs',
      'onboarding/site-update-flow.mjs', 'scripts/export-preview.mjs'
    ]),
    impact:
      'A new multi-route design cannot be previewed or approved in the hosted Worker today. `normalizeSite` ' +
      'also strips `layout`, so the form/bridge cannot pass layout through. Wiring a hosted multi-route path ' +
      'needs coordinated route/schema/approval changes, not just renderer code.'
  }),
  Object.freeze({
    id: 'hardcoded-route-and-path-sets',
    severity: 'high',
    summary: 'The four generated routes are duplicated in renderer, export, preview server and redirect proposal constants.',
    evidence: Object.freeze([
      'site/render-site-bundle.mjs', 'scripts/export-preview.mjs', 'scripts/serve-preview.mjs',
      'site/redirect-review-proposal.mjs', 'site/seo-review-proposal.mjs'
    ]),
    impact:
      'Adding or renaming routes or assets without updating all route sets causes export rejection, local ' +
      'preview 404s, incorrect redirect assumptions or asset serving gaps. Route/asset rules need one contract.'
  }),
  Object.freeze({
    id: 'duplicated-themes-and-css',
    severity: 'medium',
    summary: 'Theme palettes and CSS are duplicated between single-page and multi-page renderers and repeated in form/bridge validators.',
    evidence: Object.freeze(SITE_SPEC.themeDuplication),
    impact:
      'A new visual direction or color modes can drift between single-page, multi-page, AI draft, forms, bridge ' +
      'schema and managed config. Centralize tokens/presets in the new package and derive validators from it.'
  }),
  Object.freeze({
    id: 'bridge-vs-renderer-limit-drift',
    severity: 'medium',
    summary: 'MCP bridge site_spec accepts larger field limits than the renderer enforces.',
    evidence: Object.freeze(['integration/tool-contract.mjs', 'integration/mcp-jsonrpc.mjs', 'site/render-site.mjs']),
    impact:
      'Bridge schema allows name 120/headline 180/about 12000/service 180 while renderer caps 80/140/650/85. ' +
      'A schema-valid draft fails later with invalid_arguments instead of an explicit contract error. Unify limits ' +
      'in the WS3 contract and version any field semantics.'
  }),
  Object.freeze({
    id: 'multi-page-contact-form-gap',
    severity: 'medium',
    summary: 'Contact form rendering exists only on single-page renderSite; multi-page bundle has no form path.',
    evidence: Object.freeze(['site/render-site.mjs', 'site/render-site-bundle.mjs', 'onboarding/form-connect.mjs']),
    impact:
      'Any new multi-page design that advertises contact-form support must preserve the validated workerUrl/sitekey ' +
      'injection, CSP additions and Turnstile script or explicitly reject form connection in its contract.'
  }),
  Object.freeze({
    id: 'no-generated-asset-pipeline',
    severity: 'high',
    summary: 'Generated sites support text-only fields and inline CSS; there is no asset upload, hashed asset directory or multi-file export for generated designs.',
    evidence: Object.freeze([
      'scripts/export-preview.mjs', 'scripts/serve-preview.mjs', 'pipeline/provision-site.mjs',
      'pipeline/verify-site.mjs', 'pipeline/managed-site-config.mjs'
    ]),
    impact:
      'Real imagery/fonts/module assets require new path allowlists, preview serving, provisioning file lists, ' +
      'approval digest rules, CSP and verification, which are WS2/WS3 contract work. Current generated output ' +
      'must stay free of remote or uploaded assets.'
  }),
  Object.freeze({
    id: 'four-preview-boundaries',
    severity: 'high',
    summary: 'Four distinct preview mechanisms exist: local loopback, onboarding inline HTML, ZIP ticketed Worker origin and imported isolated preview.',
    evidence: Object.freeze([
      'scripts/export-preview.mjs', 'scripts/serve-preview.mjs', 'onboarding/worker.mjs',
      'onboarding/zip-preview-worker.mjs', 'imported/preview.mjs', 'assistant/edit-flow.mjs',
      'pipeline/pages-preview-policy.mjs', 'onboarding/site-update-flow.mjs'
    ]),
    impact:
      'A new design renderer with scripts/assets must not assume the onboarding same-origin inline preview can host ' +
      'arbitrary assets or scripts. Reuse an existing boundary or obtain an explicit contract review; never invent ' +
      'a fifth publisher/preview stack.'
  }),
  Object.freeze({
    id: 'zero-dependency-ci-without-install',
    severity: 'high',
    summary: 'CI and npm test run without npm ci/install and with no runtime dependencies; the repo is pure ESM .mjs under one root package.',
    evidence: Object.freeze(['package.json', '.github/workflows/test.yml']),
    impact:
      'Any new isolated package that needs an installed framework/build dependency (including Astro) breaks the ' +
      'offline CI contract unless the shared workflow is separately approved and changed. Prefer zero-dependency ' +
      'pure ESM that runs in Node and Workers.'
  }),
  Object.freeze({
    id: 'source-project-and-zip-limits',
    severity: 'medium',
    summary: 'ZIP upload accepts finished static files only; framework config/source is classified source_project and rejected for editing, and hosting config filenames are refused.',
    evidence: Object.freeze([
      'onboarding/website-zip.mjs', 'imported/intelligence.mjs', 'docs/contracts/IMPORTED_SITE_CONTRACTS.md'
    ]),
    impact:
      'Astro source projects cannot be uploaded/edited; only a built static output could be imported as compiled_bundle ' +
      'if it obeys the 6 MiB/8 MiB/2 MiB/128-file limits and avoids refused names. Generated designs are not ZIP imports.'
  }),
  Object.freeze({
    id: 'preview-and-test-naming-collision',
    severity: 'low',
    summary: 'Existing #237 contracts already use WS1/WS2/WS3 names; this milestone also names streams WS1/WS2/WS3.',
    evidence: Object.freeze([
      'docs/contracts/WS1-BASELINE.md', 'docs/contracts/WS2-PROVISIONING.md', 'docs/contracts/WS3-SECURITY.md'
    ]),
    impact:
      'New design contracts must use distinct files (WS1-READ.md, and future design-specific names) and must not ' +
      'overwrite or merge into #237 contracts. `src/ws1-read` is separate from `src/ws1-baseline`.'
  }),
  Object.freeze({
    id: 'shallow-live-verification',
    severity: 'medium',
    summary: 'Launch verification primarily proves homepage bytes at the expected commit; multi-page binds all pages in approval but public verification still centers the homepage.',
    evidence: Object.freeze(['pipeline/launch-site.mjs', 'pipeline/verify-site.mjs', 'site/render-site-bundle.mjs']),
    impact:
      'New routes or modules must keep the approval digest over all generated files and either extend or explicitly ' +
      'document public verification coverage per route.'
  }),
  Object.freeze({
    id: 'configured-routes-assets-owned-by-domain',
    severity: 'medium',
    summary: 'Onboarding Worker routes, ASSETS binding, D1 migrations and OAuth config are shared/domain-owned; WS1-READ cannot change them.',
    evidence: Object.freeze(['onboarding/wrangler.jsonc', 'AGENTS.md']),
    impact:
      'Serving new generated assets or previews from onboard requires coordination with Domain/#2 and #83 rather ' +
      'than adding bindings in this milestone stream.'
  })
]);

// ---------------------------------------------------------------------------
// 6. Existing tests and ownership
// ---------------------------------------------------------------------------

export const EXISTING_TESTS = Object.freeze([
  Object.freeze({ path: 'site/render-site.test.mjs', covers: 'normalizeSite limits/defaults, deterministic single-page HTML, escaping, CSP/no external assets, contactForm injection' }),
  Object.freeze({ path: 'site/render-site-bundle.test.mjs', covers: 'four-page paths, deterministic immutable bundle, escaping, no third-party assets, approval digest sensitivity' }),
  Object.freeze({ path: 'site/draft-site.test.mjs', covers: 'AI draft schema, untrusted output parsing, customer-owned fields' }),
  Object.freeze({ path: 'scripts/preview.test.mjs', covers: 'local preview export manifest, exact renderer bytes, no overwrite, loopback server routes/headers/CSP, CLI' }),
  Object.freeze({ path: 'scripts/beta-rehearsal.test.mjs', covers: 'offline one-page preview/update preview localhost rehearsal' }),
  Object.freeze({ path: 'pipeline/provision-site.test.mjs', covers: 'generated apply/provision, approved HTML exactness, preview builds off, no overwrite, forms/domain gating' }),
  Object.freeze({ path: 'pipeline/provision-multipage.test.mjs', covers: 'multi-page four-route provisioning, bundle digest required, preflight, resume and mismatch refusal' }),
  Object.freeze({ path: 'pipeline/launch-site.test.mjs', covers: 'operator launch expected HTML SHA and commit/live verification wiring' }),
  Object.freeze({ path: 'pipeline/propose-site-update.test.mjs', covers: 'preview-only exact HTML hash and approval-bound PR-only updates' }),
  Object.freeze({ path: 'pipeline/managed-site-config.test.mjs', covers: 'canonical sidecar migration/structured edits, strict keys/version, renderer byte equality' }),
  Object.freeze({ path: 'pipeline/managed-site-tree-preflight.test.mjs', covers: 'tree preflight refusal of symlinks/submodules and changed files' }),
  Object.freeze({ path: 'pipeline/reviewed-homepage-revert.test.mjs', covers: 'review-only homepage revert rules and one-page guards' }),
  Object.freeze({ path: 'onboarding/website-zip.test.mjs', covers: 'ZIP validation limits, private preview, approval, exact deployment verification' }),
  Object.freeze({ path: 'onboarding/import-report.test.mjs', covers: 'compatibility report markup fail-closed reason codes' }),
  Object.freeze({ path: 'onboarding/zip-preview-access.test.mjs', covers: 'preview host separation, ticket origin binding, script-free default' }),
  Object.freeze({ path: 'onboarding/bridge-draft-review.test.mjs', covers: 'agent draft re-render/digest match, owner fencing, status handoff' }),
  Object.freeze({ path: 'onboarding/worker.test.mjs', covers: 'onboarding routes including generated preview, review and approval' }),
  Object.freeze({ path: 'onboarding/launch-jobs.test.mjs', covers: 'approval snapshot digest and lifecycle' }),
  Object.freeze({ path: 'onboarding/site-update-flow.test.mjs', covers: 'one-page update editor, sealed review ticket, multi-page exclusion' }),
  Object.freeze({ path: 'onboarding/imported-edit-flow.test.mjs', covers: 'imported site editing, isolated preview, approval and PR flow' }),
  Object.freeze({ path: 'integration/site-draft-store.test.mjs', covers: 'site_spec digest from rendered HTML, frozen draft, tenant fencing' }),
  Object.freeze({ path: 'integration/tool-contract.test.mjs', covers: 'site_spec/update schema validation, unknown arguments, owner/account fences' }),
  Object.freeze({ path: 'imported/intelligence.test.mjs', covers: 'classification, source_project rejection, dependency checks' }),
  Object.freeze({ path: 'imported/edits.test.mjs', covers: 'span edit validation/context/serialization/digests and page snapshots' }),
  Object.freeze({ path: 'imported/publish.test.mjs', covers: 'imported PR branch/commit/approval verification' }),
  Object.freeze({ path: 'assistant/edit-flow.test.mjs', covers: 'customer assistant shared edit/preview/approval runtime' }),
  Object.freeze({ path: 'site/seo-review-proposal.test.mjs', covers: 'read-only SEO proposal over generated one/multi-page current HTML' }),
  Object.freeze({ path: 'pipeline/pages-preview-policy.test.mjs', covers: 'Pages preview policy classification/review-only states' }),
  Object.freeze({ path: 'pipeline/pages-pr-preview.test.mjs', covers: 'read-only PR preview metadata verification, no URL claim' }),
  Object.freeze({ path: 'pipeline/toolkit-preview-boundary.test.mjs', covers: 'approved launch creates project with previews off' })
]);

export const OWNERSHIP = Object.freeze({
  stream: 'WS1-READ (#313): read-only baseline and ADR only. No implementation.',
  outside: Object.freeze([
    Object.freeze({
      issue: '#165', owner: 'Customer-owned assistant',
      owns: 'Assistant runtime, Access/GitHub App automation, editor and visual parity in the customer account.',
      boundary:
        'Reuses imported/preview.mjs, imported/edits.mjs, imported/pull-request.mjs and pipeline/merge-approved-pr.mjs. ' +
        'This baseline does not edit assistant/** or change its preview contract. Any preview header/contract change needs #165 review.'
    }),
    Object.freeze({
      issue: '#237', owner: 'Universal service provisioning engine',
      owns: 'M0 WS1-BASELINE/WS2-PROVISIONING/WS3-SECURITY and M1-M4 streams (ws4..ws15, assistant/provisioning, chatbot).',
      boundary:
        'New site-design work must not fork provisioning or alter release availability. Generated-site publication keeps ' +
        'using pipeline/provision-site.mjs + verify-site.mjs; new service lifecycle integration goes through #237 contracts.'
    }),
    Object.freeze({
      issue: '#83', owner: 'Architecture and orchestration',
      owns: 'Shared-route, toolkit, Worker and orchestration changes; coordination for hosted integration.',
      boundary:
        'No route, Wrangler key, binding, migration or shared Worker edit in this stream. Any preview route or asset binding change needs #83 coordination.'
    }),
    Object.freeze({
      issue: '#43', owner: 'Shared authenticated MCP/API bridge',
      owns: 'Agent tool contract, owner linking, draft handoff and tenant fences in integration/* and bridge Worker.',
      boundary:
        'site_spec schema and headline->tagline alias are recorded as-is. Changes to tool schemas, limits or draft handoff need #43 owner agreement.'
    }),
    Object.freeze({
      issue: 'Domain/OAuth (#2)', owner: 'Provider permissions, secrets and production deployment',
      owns: 'Wrangler config, OAuth clients/scopes, production deploys and DNS.',
      boundary: 'No provider permission, secret, scope, route or deploy change here.'
    }),
    Object.freeze({
      issue: 'Current milestone WS2/WS3', owner: 'Design direction, validation/render/export contracts',
      owns: 'Visual presets/color modes/tokens, module families, site-spec versioning, route/asset rules and CI gates.',
      boundary: 'This WS1-READ supplies evidence and the proposed ADR; it does not define the visual system or implement modules.'
    })
  ]),
  downstreamSeams: Object.freeze([
    'WS2 may choose presets/tokens/module IDs only within the limits recorded here or propose versioned extensions.',
    'WS3 must decide the validation/render/export contract and package scope, and reconcile duplicated validators/themes.',
    'Wiring stream owns package.json / docs/README.md / AGENTS.md / CI workflow linkage; this stream does not touch them.'
  ])
});

// ---------------------------------------------------------------------------
// 7. Architecture decision record (proposed, awaiting owner approval)
// ---------------------------------------------------------------------------

export const ADR = Object.freeze({
  id: 'ADR-WS1-READ-001',
  status: 'proposed',
  approval: 'awaiting owner approval at milestone exit; no implementation authorized by this document',
  context: Object.freeze([
    'Current generated sites are rendered by pure browser/Worker/Node compatible ESM string templates with zero runtime dependencies.',
    'Preview, approval, provisioning, local export and verification all depend on exact byte equality of the same rendered HTML.',
    'CI runs node --test without npm install; Workers bundle modules without a build step; new Pages projects use build_command "" and destination_dir "public".',
    'The repo already keeps contract modules isolated under src/ws* with machine-checked tests, and keeps thin wrappers in site/, pipeline/, onboarding/ and scripts/.'
  ]),
  decisions: Object.freeze([
    Object.freeze({
      id: 'isolated-packages',
      decision:
        'Isolate the future design/render system as a zero-dependency pure ESM package boundary (its own directory with ' +
        'index.mjs, explicit exports, fixtures and tests) inside the existing root package; do not introduce npm workspaces, ' +
        'publishable packages or installed runtime dependencies in M0.',
      rationale: Object.freeze([
        'CI has no install step and root package has no runtime dependencies; a workspace/framework dependency would break the offline gate.',
        'Cloudflare Worker imports must resolve without Node built-ins; pure ESM modules run unchanged in Node and Workers.',
        'Existing src/ws* contract directories prove the isolated-module pattern while wiring stays owned by downstream streams.'
      ]),
      consequences: Object.freeze([
        'The package core may import only its own files and the frozen site-spec/validation contract; no node:* imports, DOM globals, fetch or provider access.',
        'Node-only helpers (filesystem export, CLI, hashing via node:crypto if needed) live in thin adapters outside the core.',
        'Any future package.json for independent publishing or workspace linking is a separate owner-approved decision and wiring change.',
        'The package must not be imported by onboarding/worker.mjs until the wiring stream and release owner approve the integration.'
      ])
    }),
    Object.freeze({
      id: 'renderer-runtime',
      decision:
        'Keep the existing Node/Worker deterministic static renderer model for generated sites; do not adopt Astro or a build ' +
        'pipeline for M0/M1. Extend a versioned pure renderer that outputs static HTML/CSS under public/ with no build command.',
      rationale: Object.freeze([
        'Hosted and agent site creation render inside the onboarding Worker at request time; Astro cannot run inside the Worker without an external build service.',
        'CI/workflow is offline and install-free; Astro adds dependencies, build output variability and supply-chain surface.',
        'Current Pages projects deploy committed static files (build_command "", destination_dir "public"); no Pages build step consumes Astro source.',
        'Exact preview == approved == deployed bytes is a core product invariant and is simplest with deterministic pure functions.',
        'ZIP import explicitly rejects unbuilt framework source (including astro.config.*) and accepts only finished static output.'
      ]),
      consequences: Object.freeze([
        'New module families render deterministic HTML/CSS strings or immutable page arrays from a versioned validated spec.',
        'No arbitrary HTML/JS/classes/secrets are introduced; CSP and escaping remain explicit parts of the contract.',
        'If assets/images/fonts/content collections become required, WS2/WS3 must specify asset paths, approval digest over assets, preview serving and provisioning/verification changes; Astro or any build step would require a new ADR with a build-service/CI budget and exact-byte proof.',
        'Legacy renderSite/renderSiteBundle remain for stored specs; dispatch by spec version rather than changing old output.'
      ])
    }),
    Object.freeze({
      id: 'integration-seam',
      decision:
        'The integration seam is a pure render contract: a versioned validated SiteSpec enters a package function and returns ' +
        'immutable ordered pages [{path, html}] plus a deterministic approval digest; thin adapters in existing consumer files ' +
        'adapt legacy callers without creating a second publishing or preview stack.',
      seam: Object.freeze([
        Object.freeze({ layer: 'Input', existing: 'site/render-site.mjs normalizeSite + integration/tool-contract.mjs site_spec + managed-config exact sidecar', future: 'versioned SiteSpec v1/v2 validation owned by WS3; legacy normalizeSite unchanged' }),
        Object.freeze({ layer: 'Render', existing: 'site/render-site.mjs renderSite, site/render-site-bundle.mjs renderSiteBundle', future: 'pure design package render(spec) -> {version, mode, pages, digest}; existing wrappers delegate only for new version specs' }),
        Object.freeze({ layer: 'Approval', existing: 'onboarding/launch-jobs.mjs approvalSnapshot; applyWebsite approvedBundleSha256; imported approval contract', future: 'digest must bind every path and byte (including any future assets); no new approval mechanism' }),
        Object.freeze({ layer: 'Publication', existing: 'pipeline/provision-site.mjs applyWebsite + pipeline/verify-site.mjs; imported uses pinImportedCommit', future: 'reuse applyWebsite/verifyWebsite and Pages build_command "" static files; no second publisher' }),
        Object.freeze({ layer: 'Preview', existing: 'scripts/export-preview.mjs + serve-preview.mjs, onboarding generated preview, ZIP preview Worker, imported isolated preview', future: 'generated design preview reuses an existing boundary consistent with its trust (no assets/scripts inline same-origin unless contract approves)' }),
        Object.freeze({ layer: 'Post-launch update', existing: 'pipeline/propose-site-update.mjs + onboarding/site-update-flow.mjs; managed-site-config; imported edits', future: 'versioned structured edit updates re-render through the same package; legacy one-page behavior frozen' })
      ]),
      rationale: Object.freeze([
        'Keeps one renderer source of truth for preview and deployment bytes.',
        'Lets WS2/WS3 build and test the package offline without touching routes/config/migrations or #237/#165 code.',
        'Downstream wiring can bind the package per consumer with narrow diffs and preserve existing availability claims.'
      ]),
      consequences: Object.freeze([
        'New package cannot import onboarding/pipeline/site modules; consumers import the package.',
        'Existing consumer tests remain the regression gate; new contract tests cover version dispatch, deterministic bytes, escaping, CSP, route allowlists and digest changes.',
        'Route/asset expansion requires updating all duplicated route sets or deriving them from the package contract in wiring.'
      ])
    })
  ]),
  alternativesConsidered: Object.freeze([
    Object.freeze({
      id: 'astro-local-build',
      title: 'Author designs in Astro and commit/upload the built static output',
      rejectedBecause: Object.freeze([
        'Cannot render at hosted/agent draft time inside the Worker.',
        'Adds install/build dependencies to an install-free CI and zero-dependency repo.',
        'Prebuilt output would need exact-byte preview/approval verification of the build artifact and provenance; current model previews the deterministic renderer directly.',
        'No current requirement (content collections, islands, image optimization) justifies the build chain.'
      ]),
      revisitWhen: 'A concrete requirement needs server-side build tooling and an owner-approved build service or CI pipeline with exact preview/deploy parity and security review.'
    }),
    Object.freeze({
      id: 'npm-workspaces-package',
      title: 'Publish/workspace the new design renderer as a separately versioned npm package',
      rejectedBecause: Object.freeze([
        'Root package/CI has no install step and only devDependencies for browser tests.',
        'Adds workspace/lockfile/package manager churn and a second dependency graph for a module the Worker must inline.',
        'The monorepo already isolates contract modules by directory and explicit index exports.'
      ]),
      revisitWhen: 'Multiple independent release cadences or external consumers require package distribution and the wiring owner accepts install/build changes.'
    }),
    Object.freeze({
      id: 'second-preview-or-publish-stack',
      title: 'Add a dedicated generated-site preview host and new provisioning path',
      rejectedBecause: Object.freeze([
        'Violates single publishing path and #165/#237/#43 boundaries; current preview boundaries already cover local, hosted inline, ZIP ticketed and imported isolated cases.',
        'Would require new routes, bindings, secrets, config and Domain release coordination for no proven need.'
      ]),
      revisitWhen: 'Generated designs include executable or multi-asset content that the existing preview trust boundaries cannot serve, with a coordinated security/routing ADR.'
    })
  ])
});

// ---------------------------------------------------------------------------
// Lookups and summaries
// ---------------------------------------------------------------------------

export function findPreview(id) {
  return PREVIEW_BOUNDARIES.find(preview => preview.id === id) ?? null;
}

export function findRisk(id) {
  return COMPATIBILITY_RISKS.find(risk => risk.id === id) ?? null;
}

export function findTest(path) {
  return EXISTING_TESTS.find(test => test.path === path) ?? null;
}

export function summarizeBaseline() {
  return Object.freeze({
    version: BASELINE_VERSION,
    date: BASELINE_DATE,
    commit: BASELINE_COMMIT,
    hub: HUB_ISSUE,
    siteSpecFields: SITE_SPEC.fields.map(field => field.name),
    rendererModules: RENDER_PIPELINE.modules.map(module => module.id),
    previewBoundaries: PREVIEW_BOUNDARIES.map(preview => preview.id),
    risks: COMPATIBILITY_RISKS.map(risk => `${risk.severity}:${risk.id}`),
    existingTests: EXISTING_TESTS.length,
    adr: `${ADR.id} (${ADR.status})`
  });
}

export function renderMarkdownSummary() {
  const riskRows = COMPATIBILITY_RISKS
    .map(risk => `| ${risk.severity} | \`${risk.id}\` | ${risk.summary} |`)
    .join('\n');
  return [
    `# WS1-READ baseline summary (${BASELINE_DATE}, ${BASELINE_COMMIT.slice(0, 12)})`,
    '',
    `Hub: ${HUB_ISSUE}`,
    '',
    `Site spec fields: ${SITE_SPEC.fields.map(field => '\`' + field.name + '\`').join(', ')}`,
    `Renderers: ${RENDER_PIPELINE.modules.map(module => '\`' + module.path + '\`').join(', ')}`,
    `Preview boundaries: ${PREVIEW_BOUNDARIES.map(preview => '\`' + preview.id + '\`').join(', ')}`,
    `Existing tests recorded: ${EXISTING_TESTS.length}`,
    `ADR: ${ADR.id} (${ADR.status})`,
    '',
    '| Severity | Risk | Summary |',
    '| --- | --- | --- |',
    riskRows
  ].join('\n');
}
