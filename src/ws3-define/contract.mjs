// WS3-DEFINE contract metadata, project boundaries, CI gates, module fixture
// format, package scopes and owner review gate (hub #313, work thread #318).
//
// Contract definition only: no renderer implementation, route, Worker, Wrangler
// key, migration, provider call, release-matrix change or shared-file edit. No
// implementation is authorized until the milestone contract is owner-approved.

export const CONTRACT_VERSION = 1;
export const CONTRACT_DATE = '2026-12-30';
export const HUB_ISSUE = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313';
export const WORK_THREAD = 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/318';
export const STATUS = 'proposed-awaiting-owner-approval';
export const MILESTONE =
  'M0 WS3-DEFINE — typed props, manifest/version/dependencies, deterministic IDs and static routing, ' +
  'shell slots, asset rights/status, escaped content/validated URLs, no arbitrary HTML/JS/classes/secrets, ' +
  'render/export contracts, CI gates, module fixture format, package scopes and owner review';

export const SCOPE = Object.freeze({
  own: Object.freeze([
    'src/ws3-define/**',
    'tests/ws3-define-check.mjs',
    'tests/fixtures/ws3-define/**',
    'docs/contracts/WS3-DEFINE.md'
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
    'src/ws1-baseline/inventory.mjs',
    'src/ws1-read/baseline.mjs',
    'src/ws2-define/contract.mjs',
    'tests/ws1-baseline-check.mjs',
    'tests/ws1-read-check.mjs',
    'tests/ws2-define-check.mjs',
    'docs/contracts/WS1-BASELINE.md',
    'docs/contracts/WS1-READ.md',
    'docs/contracts/WS2-DEFINE.md',
    'docs/contracts/WS2-PROVISIONING.md',
    'docs/contracts/WS3-SECURITY.md'
  ]),
  status:
    'contract definition only; no renderer, export, route, config, migration, provider, scope or availability change'
});

export const PROJECT_BOUNDARIES = Object.freeze([
  Object.freeze({
    owner: '#165',
    area: 'Customer-owned assistant',
    owns: 'Assistant runtime, Access/GitHub App automation, editor and visual parity in the customer account.',
    ws3Boundary:
      'Consumes the approved design contract through the shared imported-site edit/preview/PR path; no assistant edits ' +
      'or second publishing stack in WS3.'
  }),
  Object.freeze({
    owner: '#237',
    area: 'Universal service provisioning engine',
    owns: 'M0 WS1-BASELINE/WS2-PROVISIONING/WS3-SECURITY and M1-M4 service lifecycle.',
    ws3Boundary:
      'No provisioning, lifecycle, release-matrix or availability change. Future generated-design publication stays on ' +
      'pipeline/provision-site.mjs + verify-site.mjs and existing #237 contracts.'
  }),
  Object.freeze({
    owner: '#83',
    area: 'Architecture and orchestration',
    owns: 'Shared routes, toolkit, Worker, orchestration and architecture review.',
    ws3Boundary:
      'No route, Wrangler key, binding, migration or shared Worker edit. Any preview route or asset binding change ' +
      'needs #83 coordination through the wiring stream.'
  }),
  Object.freeze({
    owner: '#43',
    area: 'Shared authenticated MCP/API bridge',
    owns: 'Agent tool contract, owner linking, draft handoff and tenant fences in integration/* and bridge Worker.',
    ws3Boundary:
      'No tool schema, site_spec alias/limit or handoff change. Future typed v2 props are a bridge wiring decision.'
  }),
  Object.freeze({
    owner: 'Domain/OAuth #2',
    area: 'Provider permissions, secrets and production deployment',
    owns: 'Wrangler config, OAuth clients/scopes, production deploys and DNS.',
    ws3Boundary:
      'No provider permission, secret, credential, OAuth scope, route or deploy change; no durable customer credentials.'
  }),
  Object.freeze({
    owner: 'Wiring stream',
    area: 'Shared linkage and consumers',
    owns: 'package.json, docs/README.md, AGENTS.md, CI workflow and consumer integration.',
    ws3Boundary:
      'WS3 only proposes CI gate commands, fixture format and package scopes; the wiring stream edits shared files and ' +
      'links the check into npm test and CI.'
  })
]);

// Exact commands agreed for the contract/implementation gate. All commands are
// runnable in the current repository without an install step; no package.json
// or workflow edit is made by WS3.
export const CI_GATE_COMMANDS = Object.freeze([
  Object.freeze({
    id: 'ws1-baseline-check',
    command: 'node --test tests/ws1-baseline-check.mjs',
    phase: 'contracts',
    required: true,
    evidence: 'WS1 baseline inventory and journey fixtures stay honest'
  }),
  Object.freeze({
    id: 'ws1-read-check',
    command: 'node --test tests/ws1-read-check.mjs',
    phase: 'contracts',
    required: true,
    evidence: 'Read-only baseline, ADR and representative export stay honest'
  }),
  Object.freeze({
    id: 'ws2-define-check',
    command: 'node --test tests/ws2-define-check.mjs',
    phase: 'contracts',
    required: true,
    evidence: 'Presets, tokens, module IDs, versioning, routes/assets and scoped CSS contract'
  }),
  Object.freeze({
    id: 'ws3-define-check',
    command: 'node --test tests/ws3-define-check.mjs',
    phase: 'contracts',
    required: true,
    evidence: 'Typed props, manifest, slots/routes, assets, safety, fixtures, CI/package scope and owner plan digest'
  }),
  Object.freeze({
    id: 'full-test-suite',
    command: 'npm test',
    phase: 'ci',
    required: true,
    evidence:
      'Existing CI gate; tests/*-check.mjs glob picks up this check without a package.json edit (wiring stream owns linkage)'
  }),
  Object.freeze({
    id: 'distribution-gate',
    command: 'npm run qa:distribution',
    phase: 'ci',
    required: true,
    evidence: 'Existing CI release-matrix claim gate; availability remains unchanged'
  }),
  Object.freeze({
    id: 'onboarding-preflight',
    command: 'npm run preflight:onboarding',
    phase: 'ci',
    required: true,
    evidence: 'Existing CI onboarding configuration preflight'
  }),
  Object.freeze({
    id: 'worker-syntax',
    command: 'node --check onboarding/worker.mjs',
    phase: 'ci',
    required: true,
    evidence: 'Existing CI Worker syntax check; no WS3 wiring in the Worker'
  })
]);

export const CI_GATE_POLICY = Object.freeze({
  runtime: 'Node >= 22.5.0, install-free CI (no npm ci/npm install step)',
  wiringOwner: 'wiring stream (package.json and .github/workflows/test.yml are not edited by WS3)',
  futureImplementationRule:
    'A future design renderer/export adapter must land behind the same commands through a wiring PR; adding any new ' +
    'dependency, build step or package script requires an owner-approved ADR and wiring change.',
  liveAcceptanceRule: 'A green contract check is not live-provider or independent customer acceptance.'
});

export const MODULE_FIXTURE_FORMAT = Object.freeze({
  schema: 'launch-and-own/module-fixture-set',
  version: 1,
  caseSchema: 'launch-and-own/module-fixture',
  caseVersion: 1,
  collectionFields: Object.freeze(['v', 'schema', 'recordedAt', 'cases']),
  caseFields: Object.freeze([
    'id',
    'moduleId',
    'preset',
    'colorMode',
    'density',
    'scopeKey',
    'slot',
    'instanceId',
    'props',
    'expected'
  ]),
  expectedFields: Object.freeze([
    'slot',
    'landmark',
    'headingLevel',
    'classes',
    'urls',
    'boundProps',
    'assets'
  ]),
  fieldRules: Object.freeze({
    id: 'Unique lowercase fixture id (letters, digits, dot, hyphen).',
    moduleId: 'One of the 14 stable WS2 module family.variant IDs.',
    preset: 'Preset that supports moduleId in WS2 PRESETS[id].supportedModuleIds.',
    colorMode: 'light or dark; resolveTokens must resolve.',
    density: 'comfortable or compact; resolveTokens must resolve.',
    scopeKey: 'Opaque fictional runtime key from WS2 isValidScopeKey (for example site:alder-rye-fixture).',
    slot: 'header for header family, footer for footer family, or <page>:<NN> for content.',
    instanceId: 'Derived by WS2 deriveInstanceId(scopeKey, slot, moduleId); never stored as a free-form id.',
    props: 'Typed props matching WS3 MODULE_PROP_SCHEMAS for moduleId; contact.form includes a validated contactForm.',
    expected:
      'Contract expectations: slot equality, landmark, heading level, closed lo-* class allowlist, validated URL ' +
      '{ value, kind } entries, supplied prop keys and an empty assets list (assets disabled).'
  }),
  rules: Object.freeze([
    'One fixture per module variant ID: all 14 MODULE_IDS are covered exactly once.',
    'Fixtures use fictional business copy and .example emails; no real personal data, tokens or secrets.',
    'Props are plain typed content only; raw HTML, JS, arbitrary classes/URLs and unknown props are invalid.',
    'Expected classes are a subset of WS3 ALLOWED_CLASSES and urls validate through validateUrl(value, { kind }).',
    'assets must be [] until an owner-approved asset contract enables the disabled pipeline.',
    'Fixtures are checked against WS2 scope IDs, tokens and preset support; no renderer is implemented in M0.'
  ])
});

export const PACKAGE_SCOPES = Object.freeze({
  schema: 'launch-and-own/package-scopes',
  version: 1,
  noWorkspacesOrRuntimeDependencies: true,
  scopes: Object.freeze([
    Object.freeze({
      id: 'design-contract',
      directories: Object.freeze(['src/ws2-define', 'src/ws3-define']),
      runtime: 'zero-dependency pure ESM; runs unchanged in Node and Workers',
      status: 'contract-only-proposed',
      allowedImports: Object.freeze([
        'own sibling ./*.mjs files',
        'src/ws2-define/index.mjs (frozen design contract)'
      ]),
      forbiddenImports: Object.freeze([
        'node:* builtins',
        'DOM globals',
        'network fetch',
        'site/*',
        'pipeline/*',
        'onboarding/*',
        'scripts/*',
        'integration/*',
        'assistant/*',
        'imported/*'
      ]),
      owner: 'milestone WS2/WS3 contract streams'
    }),
    Object.freeze({
      id: 'design-renderer',
      plannedLocation: 'src/design-renderer (not created in M0)',
      runtime: 'zero-dependency pure ESM renderer; no node:* or DOM globals',
      status: 'not-implemented-until-owner-approval',
      allowedImports: Object.freeze(['design-contract package only']),
      forbiddenImports: Object.freeze([
        'node:*',
        'site/* legacy renderers',
        'onboarding/*',
        'pipeline/*',
        'scripts/*'
      ]),
      owner: 'future implementation stream after owner approval; ADR-WS1-READ-001'
    }),
    Object.freeze({
      id: 'node-export-adapter',
      plannedLocation: 'scripts/* and future CLI/export entry (not created in M0)',
      runtime: 'Node-only thin adapter around the pure renderer/export contract',
      status: 'not-implemented-until-owner-approval',
      allowedImports: Object.freeze(['node:fs/promises, node:path, node:crypto', 'design-renderer package']),
      forbiddenImports: Object.freeze(['provider SDKs', 'network fetch', 'second publishing/preview stack']),
      owner: 'wiring stream with #83 and Domain review'
    }),
    Object.freeze({
      id: 'consumer-integration',
      directories: Object.freeze([
        'package.json',
        '.github/**',
        'docs/README.md',
        'AGENTS.md',
        'onboarding/worker.mjs',
        'site/**',
        'pipeline/**',
        'integration/**'
      ]),
      runtime: 'existing application wiring',
      status: 'not-edited-by-ws3',
      allowedImports: Object.freeze(['approved design package exports after wiring approval only']),
      forbiddenImports: Object.freeze(['second publishing/preview stack', 'unenforced direct module internals']),
      owner: 'wiring stream with #83/#165/#237/#43/Domain owners'
    }),
    Object.freeze({
      id: 'legacy-v1-renderers',
      directories: Object.freeze(['site/render-site.mjs', 'site/render-site-bundle.mjs']),
      runtime: 'existing Node + Worker renderers',
      status: 'frozen-legacy-unchanged',
      allowedImports: Object.freeze(['existing imports only']),
      forbiddenImports: Object.freeze(['design package before owner approval']),
      owner: 'existing site/renderer owners'
    }),
    Object.freeze({
      id: 'publishing-and-provisioning',
      directories: Object.freeze([
        'pipeline/**',
        'onboarding/**',
        'distribution/release-matrix.json'
      ]),
      runtime: 'existing publishing/provisioning path',
      status: 'single-publishing-path-unchanged',
      allowedImports: Object.freeze(['existing imports only']),
      forbiddenImports: Object.freeze(['forked publishing path', 'new release availability claims']),
      owner: '#237 / #83 / Domain owners'
    })
  ]),
  futureBoundaryRule:
    'Any future npm workspace, separately published package, build step or runtime dependency is a new owner-approved ' +
    'ADR and wiring change; M0 creates directories and pure contracts only.'
});

export const OWNER_REVIEW_CONTRACT = Object.freeze({
  schema: 'launch-and-own/owner-review',
  version: 1,
  status: STATUS,
  ownerGate:
    'At milestone exit the owner reviews ADR-WS1-READ-001, WS2-DEFINE and WS3-DEFINE and approves the exact plan ' +
    'digest before any implementation, wiring, route, config or availability change.',
  reviewArtifacts: Object.freeze([
    Object.freeze({
      id: 'ADR-WS1-READ-001',
      path: 'docs/contracts/WS1-READ.md',
      role: 'design/ADR and baseline'
    }),
    Object.freeze({
      id: 'WS2-DEFINE',
      path: 'docs/contracts/WS2-DEFINE.md',
      role: 'visual direction, tokens, module IDs, versioning, routes/assets, scoped CSS/provenance'
    }),
    Object.freeze({
      id: 'WS3-DEFINE',
      path: 'docs/contracts/WS3-DEFINE.md',
      role: 'typed props, manifest/dependencies, slots/static routing, assets, safety, render/export, CI/fixtures/package scopes'
    })
  ]),
  requiredRecordFields: Object.freeze([
    'reviewer',
    'role',
    'decision',
    'recordedAt',
    'planDigest',
    'artifacts',
    'notes'
  ]),
  decisions: Object.freeze(['approved', 'changes-requested', 'rejected']),
  artifactRecordFields: Object.freeze(['id', 'path', 'digest']),
  planDigestRule:
    'SHA-256 over canonical JSON (sorted object keys, preserved array order) of buildPlanDescriptor(): contract ' +
    'metadata, module prop schemas, design manifest digest, fixture format, asset/safety/render/export contracts, ' +
    'CI gate commands and package scopes.',
  staleEvidenceRules: Object.freeze([
    'planDigest must equal computePlanDigest() for the current contract; any different or truncated digest is stale/substituted.',
    'Artifact records must cover every review artifact id/path with 64-hex digests and no extra or duplicate entries.',
    'When expectedArtifacts digests are supplied by the caller, any mismatch is refused as stale or substituted evidence.',
    'Only decision "approved" with a fresh matching plan digest passes the owner gate; changes-requested/rejected do not.',
    'Verification is pure: it accepts no provider, export or mutation callback and writes nothing.'
  ]),
  noImplementationUntilApproved: true,
  sideEffectPolicy: 'Pure record verification only; no provider, export, file write or mutation callback is accepted or invoked.'
});

export const SAFETY_CONTRACT = Object.freeze({
  schema: 'launch-and-own/render-safety',
  version: 1,
  escaping: Object.freeze({
    function: 'escapeHtml',
    entities: Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }),
    rule: 'Every customer/content text and attribute value is escaped; raw HTML/JS/style is never accepted.'
  }),
  textRules: Object.freeze([
    'Plain text only: reject angle brackets, control characters, template syntax, CSS injection patterns and URLs in copy.',
    'Reject JavaScript/data/vbscript schemes, event-handler patterns, private keys, provider tokens and labelled secrets.',
    'Normalize whitespace with trim + collapse before bounds checks; empty required text is rejected.'
  ]),
  urlKinds: Object.freeze([
    Object.freeze({ kind: 'route', rule: 'Exact WS2 ROUTE_RULES.allowedUrlPaths entry only; no query/hash/traversal/absolute form.' }),
    Object.freeze({ kind: 'fragment', rule: '#main or #lo-<12 lowercase hex> (deterministic instance anchor) only.' }),
    Object.freeze({ kind: 'mailto', rule: 'mailto: plus a validated public email; no query, headers, fragments or multiple recipients.' }),
    Object.freeze({ kind: 'worker-url', rule: 'https://<label>.<label>.workers.dev only; lowercase labels, no credentials/port/path/query.' }),
    Object.freeze({ kind: 'form-action', rule: 'validated worker-url + /submit only; matches legacy contact form boundary.' }),
    Object.freeze({ kind: 'turnstile-script', rule: 'exact https://challenges.cloudflare.com/turnstile/v0/api.js only.' })
  ]),
  forbiddenSchemes: Object.freeze(['http:', 'https:', 'data:', 'blob:', 'javascript:', 'file:', 'vbscript:', '//']),
  classRules: Object.freeze([
    'Only closed ALLOWED_CLASSES names with the lo- prefix may appear in markup.',
    'No arbitrary classes, inline style attributes, event-handler attributes, srcdoc or script bodies.',
    'Rendered HTML tags/attributes are allowlisted; remote assets/images/fonts/frames/objects are refused.'
  ]),
  secretRules: Object.freeze([
    'Scan specs, props, fixtures, manifests, asset metadata and rendered output for GitHub tokens, private keys, Bearer tokens and labelled secrets.',
    'Secret findings report only path/code and never echo the matched secret value.',
    'Fixtures use fictional businesses and .example email addresses only.'
  ])
});

export const REVIEW_CHECKLIST = Object.freeze([
  Object.freeze({
    id: 'typed-props',
    requirement: 'Every module variant has a closed typed prop schema, defaults/limits and unknown-prop/refusal coverage',
    evidence: 'MODULE_PROP_SCHEMAS, validateModuleProps, validateSpecTypedProps'
  }),
  Object.freeze({
    id: 'manifest-version-dependencies',
    requirement: 'Versioned design manifest, module versions, preset support, dependencies and spec dependency checks',
    evidence: 'DESIGN_MANIFEST, validateDesignManifest, checkSpecDependencies'
  }),
  Object.freeze({
    id: 'deterministic-ids-static-routing',
    requirement: 'Deterministic instance/anchor IDs from WS2 and fixed static route outputs with plan digests',
    evidence: 'buildSlotPlan, buildRenderPlan, validateRenderPlan, deriveInstanceId, ROUTE_RULES'
  }),
  Object.freeze({
    id: 'shell-slots',
    requirement: 'Single header/main/footer shell slots and ordered per-page content slots',
    evidence: 'SHELL_SLOTS, buildSlotPlan, validateSlotPlan'
  }),
  Object.freeze({
    id: 'render-export-contracts',
    requirement: 'Pure render contract verifies pages, slots, CSS, provenance, digest and export manifest; no renderer implemented yet',
    evidence: 'RENDER_CONTRACT, validateRenderResult, buildExportManifest, validateExportManifest'
  }),
  Object.freeze({
    id: 'asset-rights-status',
    requirement: 'Disabled asset pipeline plus explicit rights/status/alt/digest metadata and refusal of admission',
    evidence: 'ASSET_RIGHTS_CONTRACT, validateAssetRecord, validateAssetSet, admitAssets'
  }),
  Object.freeze({
    id: 'escaped-content-validated-urls',
    requirement: 'Escaped text and validated URL kinds for routes, fragments, mailto, worker/form-action and Turnstile',
    evidence: 'escapeHtml, validateSafeText, validateUrl, validateContactFormAttachment'
  }),
  Object.freeze({
    id: 'no-arbitrary-html-js-classes-secrets',
    requirement: 'Closed class allowlist, rendered HTML allowlist and secret scanning refuse arbitrary HTML/JS/classes/secrets',
    evidence: 'ALLOWED_CLASSES, validateClassTokens, validateRenderedHtml, scanSecrets'
  }),
  Object.freeze({
    id: 'module-fixture-format',
    requirement: 'Agreed module fixture format with all 14 variant cases validated against WS2/WS3 contracts',
    evidence: 'MODULE_FIXTURE_FORMAT, validateModuleFixtureCase, validateModuleFixtureSet, tests/fixtures/ws3-define/module-fixtures.json'
  }),
  Object.freeze({
    id: 'ci-gate-commands',
    requirement: 'Agreed runnable contract/CI gate commands without WS3 editing package.json or workflow',
    evidence: 'CI_GATE_COMMANDS, CI_GATE_POLICY, docs/contracts/WS3-DEFINE.md'
  }),
  Object.freeze({
    id: 'package-scopes',
    requirement: 'Exact package/import scopes and no-overlap boundaries with #165/#237/#83/#43/Domain/wiring',
    evidence: 'PACKAGE_SCOPES, PROJECT_BOUNDARIES, purity checks'
  }),
  Object.freeze({
    id: 'owner-review-plan-digest',
    requirement: 'Owner reviews ADR and contracts against an exact deterministic plan digest with stale/substituted refusal',
    evidence: 'OWNER_REVIEW_CONTRACT, buildPlanDescriptor, computePlanDigest, verifyOwnerReview'
  }),
  Object.freeze({
    id: 'no-shared-edits-no-implementation',
    requirement: 'No shared files, routes, config, migrations, provider calls or renderer implementation before approval',
    evidence: 'SCOPE.notTouched, purity test, proposed status and owner gate'
  })
]);
