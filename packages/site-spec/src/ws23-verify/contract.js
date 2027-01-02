// WS23 M2/M4 acceptance verification, existing-boundary map, opt-in native
// site-spec adapter contract, allowed paths and rollback plan (M5 hub #313).
//
// Pure ESM data: no Node built-ins, DOM globals, network calls or callbacks.
// WS23 is an offline verification/contract slice. It never calls a provider,
// never exports or publishes files, never mutates production code and never
// records owner acceptance on the owner's behalf.

export const WS23_SCHEMA = 'launch-and-own/ws23-verify';
export const WS23_VERSION = 1;
export const WS23_BOUNDARY_MAP_SCHEMA = 'launch-and-own/ws23-boundary-map';
export const WS23_BOUNDARY_MAP_VERSION = 1;
export const WS23_CONTRACT_VERSION_REPORT_SCHEMA = 'launch-and-own/ws23-contract-versions';
export const WS23_CONTRACT_VERSION_REPORT_VERSION = 1;
export const WS23_M2_ACCEPTANCE_SCHEMA = 'launch-and-own/ws23-m2-acceptance-check';
export const WS23_M2_ACCEPTANCE_VERSION = 1;
export const WS23_M4_ACCEPTANCE_SCHEMA = 'launch-and-own/ws23-m4-acceptance-check';
export const WS23_M4_ACCEPTANCE_VERSION = 1;
export const WS23_VERIFICATION_SCHEMA = 'launch-and-own/ws23-verification-report';
export const WS23_VERIFICATION_VERSION = 1;
export const WS23_VALIDATION_SCHEMA = 'launch-and-own/ws23-validation';
export const WS23_VALIDATION_VERSION = 1;
export const WS23_NATIVE_ADAPTER_SCHEMA = 'launch-and-own/ws23-native-site-spec-adapter';
export const WS23_NATIVE_ADAPTER_VERSION = 1;
export const WS23_ADAPTER_RESOLUTION_SCHEMA = 'launch-and-own/ws23-native-site-spec-adapter-resolution';
export const WS23_ADAPTER_RESOLUTION_VERSION = 1;
export const WS23_ROLLBACK_SCHEMA = 'launch-and-own/ws23-rollback-plan';
export const WS23_ROLLBACK_VERSION = 1;
export const WS23_ROLLBACK_VALIDATION_SCHEMA = 'launch-and-own/ws23-rollback-validation';
export const WS23_ROLLBACK_VALIDATION_VERSION = 1;
export const WS23_CLI_SCHEMA = 'launch-and-own/ws23-cli';
export const WS23_CLI_VERSION = 1;

export const WS23_NOTICE =
  'WS23 is an offline M5 verification and boundary-mapping slice. It verifies exact M0/M2/M3/M4 contract versions and acceptance posture, records existing manual/ZIP/export/preview/plan/publication/maintenance boundaries, defines a default-disabled opt-in native site-spec adapter and records allowed paths and rollback. It performs no provider, export, publication, mutation or live-service action and never records owner acceptance.';

export const WS23_SCOPE = Object.freeze({
  milestone: 'M5 — Launch & Own integration and standalone customer-owned export',
  hubIssue: 'https://github.com/mitchelldawkinsjr/launch-and-own/issues/313',
  workstream: 'WS23 — verify M2/M4 acceptance, map existing boundaries, define opt-in native site-spec adapter, allowed paths and rollback',
  implementationStatus: 'implemented-offline-verification-slice',
  productionWired: false,
  productionSideEffects: false
});

// Exact contract versions verified against the live M0/M2/M3/M4 slice entry
// points. `repositoryKey` selects the live namespace in ./repository.mjs;
// `expected` is the exact exported constant value (canonical JSON compare).
export const WS23_CONTRACT_VERSIONS = Object.freeze([
  Object.freeze({
    stream: 'M0-WS1-READ',
    title: 'Read-only baseline and architecture decision record',
    module: 'src/ws1-read/index.mjs',
    repositoryKey: 'ws1Read',
    expected: Object.freeze({
      BASELINE_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M0-WS2-DEFINE',
    title: 'Visual direction, tokens, module IDs, versioning, routes/assets and scoped CSS contract',
    module: 'src/ws2-define/index.mjs',
    repositoryKey: 'ws2',
    expected: Object.freeze({
      CONTRACT_VERSION: 1,
      SITE_SPEC_SCHEMA: 'launch-and-own/site-spec',
      LEGACY_SITE_SPEC_VERSION: 1,
      CURRENT_SITE_SPEC_VERSION: 2
    })
  }),
  Object.freeze({
    stream: 'M0-WS3-DEFINE',
    title: 'Typed props, manifest/dependencies, render/export safety and owner review contract',
    module: 'src/ws3-define/index.mjs',
    repositoryKey: 'ws3',
    expected: Object.freeze({
      CONTRACT_VERSION: 1,
      DESIGN_RENDERER_VERSION: 1,
      EXPORT_MANIFEST_SCHEMA: 'launch-and-own/design-export',
      EXPORT_MANIFEST_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M1-WS4-DESIGN-SYSTEM',
    title: 'Design system tokens, primitives, contrast and scoped styles',
    module: 'packages/site-spec/design-system/index.mjs',
    repositoryKey: 'ws4',
    expected: Object.freeze({
      DESIGN_SYSTEM_SCHEMA: 'launch-and-own/design-system',
      DESIGN_SYSTEM_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M2-WS5-IMPLEMENT',
    title: 'Typed schema, registry, version compatibility and validator',
    module: 'packages/site-spec/src/ws5-implement/index.mjs',
    repositoryKey: 'ws5',
    expected: Object.freeze({
      CONTRACT_VERSION: 1,
      SCHEMA_VERSION: 1,
      REGISTRY_VERSION: 1,
      MODULE_VERSION: 1,
      VALIDATOR_VERSION: 1,
      MODULE_REGISTRY_SCHEMA: 'launch-and-own/module-registry',
      MODULE_REGISTRY_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M2-WS6-IMPLEMENT',
    title: 'Deterministic static composition, shell, CLI and SEO/local assets',
    module: 'packages/site-spec/src/ws6-implement/index.mjs',
    repositoryKey: 'ws6',
    expected: Object.freeze({
      WS6_SCHEMA: 'launch-and-own/ws6-implement',
      WS6_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M2-WS7-IMPLEMENT',
    title: 'Shell and content variants',
    module: 'packages/site-spec/src/ws7-implement/index.mjs',
    repositoryKey: 'ws7',
    expected: Object.freeze({
      WS7_SCHEMA: 'launch-and-own/ws7-implement',
      WS7_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M2-WS8-IMPLEMENT',
    title: 'Content variants',
    module: 'packages/site-spec/src/ws8-implement/index.mjs',
    repositoryKey: 'ws8',
    expected: Object.freeze({
      WS8_SCHEMA: 'launch-and-own/ws8-implement',
      WS8_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M2-WS9-COMPOSE',
    title: 'Nonprofit and home-services proof sites',
    module: 'packages/site-spec/src/ws9-compose/index.mjs',
    repositoryKey: 'ws9',
    expected: Object.freeze({
      WS9_SCHEMA: 'launch-and-own/ws9-compose',
      WS9_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M2-WS10-INDEPENDENT',
    title: 'Independent review, licenses, markup safety and owner acceptance gate',
    module: 'packages/site-spec/src/ws10-independent/index.mjs',
    repositoryKey: 'ws10',
    expected: Object.freeze({
      WS10_SCHEMA: 'launch-and-own/ws10-independent',
      WS10_VERSION: 1,
      WS10_REVIEW_REPORT_SCHEMA: 'launch-and-own/ws10-review-report',
      WS10_REVIEW_REPORT_VERSION: 2,
      WS10_CHECK_EVIDENCE_SCHEMA: 'launch-and-own/ws10-check-evidence',
      WS10_CHECK_EVIDENCE_VERSION: 2,
      WS10_PROOF_SCHEMA: 'launch-and-own/ws10-integration-proof',
      WS10_PROOF_VERSION: 1,
      WS10_OWNER_ACCEPTANCE_SCHEMA: 'launch-and-own/ws10-owner-acceptance',
      WS10_OWNER_ACCEPTANCE_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M3-WS11-CONFIRM',
    title: 'M2 confirmation, conventions and scoped plan',
    module: 'packages/site-spec/src/ws11-confirm/index.mjs',
    repositoryKey: 'ws11',
    expected: Object.freeze({
      WS11_SCHEMA: 'launch-and-own/ws11-confirm',
      WS11_VERSION: 1,
      WS11_PLAN_SCHEMA: 'launch-and-own/ws11-m3-scoped-plan',
      WS11_PLAN_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M3-WS12-SHELL',
    title: 'Shell and hero variants',
    module: 'packages/site-spec/src/ws12-shell/index.mjs',
    repositoryKey: 'ws12',
    expected: Object.freeze({
      WS12_SCHEMA: 'launch-and-own/ws12-shell',
      WS12_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M3-WS13-SERVICE',
    title: 'Service and story variants',
    module: 'packages/site-spec/src/ws13-service/index.mjs',
    repositoryKey: 'ws13',
    expected: Object.freeze({
      WS13_SCHEMA: 'launch-and-own/ws13-service',
      WS13_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M3-WS14-TRUST',
    title: 'Trust and projects variants',
    module: 'packages/site-spec/src/ws14-trust/index.mjs',
    repositoryKey: 'ws14',
    expected: Object.freeze({
      WS14_VARIANT_IDS: Object.freeze([
        'trust.logo-strip',
        'trust.credentials',
        'statistics.metrics-grid',
        'gallery.project-showcase',
        'projects.project-grid',
        'projects.progress-cards'
      ])
    })
  }),
  Object.freeze({
    stream: 'M3-WS15-CONVERSION',
    title: 'Conversion variants',
    module: 'packages/site-spec/src/ws15-conversion/index.mjs',
    repositoryKey: 'ws15',
    expected: Object.freeze({
      WS15_SCHEMA: 'launch-and-own/ws15-conversion',
      WS15_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M3-WS16-PEOPLE',
    title: 'People and editorial variants',
    module: 'packages/site-spec/src/ws16-people/index.mjs',
    repositoryKey: 'ws16',
    expected: Object.freeze({
      WS16_SCHEMA: 'launch-and-own/ws16-people',
      WS16_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M3-WS17-REGISTRY',
    title: 'Reconciled 35-variant / 18-family registry',
    module: 'packages/site-spec/src/ws17-registry/index.mjs',
    repositoryKey: 'ws17',
    expected: Object.freeze({
      WS17_SCHEMA: 'launch-and-own/ws17-registry',
      WS17_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M4-WS18-INDUSTRY',
    title: 'Industry presets',
    module: 'packages/site-spec/src/ws18-industry/index.mjs',
    repositoryKey: 'ws18',
    expected: Object.freeze({
      WS18_SCHEMA: 'launch-and-own/ws18-industry',
      WS18_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M4-WS19-MULTI',
    title: 'Multi-page and one-page composition',
    module: 'packages/site-spec/src/ws19-multi/index.mjs',
    repositoryKey: 'ws19',
    expected: Object.freeze({
      WS19_SCHEMA: 'launch-and-own/ws19-multi',
      WS19_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M4-WS20-LOCAL',
    title: 'Local module catalog and website preview',
    module: 'packages/site-spec/src/ws20-local/index.mjs',
    repositoryKey: 'ws20',
    expected: Object.freeze({
      WS20_SCHEMA: 'launch-and-own/ws20-local',
      WS20_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M4-WS21-RUN',
    title: 'Continuous QA and visual acceptance',
    module: 'packages/site-spec/src/ws21-run/index.mjs',
    repositoryKey: 'ws21',
    expected: Object.freeze({
      WS21_SCHEMA: 'launch-and-own/ws21-qa',
      WS21_VERSION: 1
    })
  }),
  Object.freeze({
    stream: 'M4-WS22-INDEPENDENT',
    title: 'Independent integration review, performance evidence and release handoff',
    module: 'packages/site-spec/src/ws22-independent/index.mjs',
    repositoryKey: 'ws22',
    expected: Object.freeze({
      WS22_SCHEMA: 'launch-and-own/ws22-independent',
      WS22_VERSION: 1,
      WS22_REVIEW_SCHEMA: 'launch-and-own/ws22-integration-review',
      WS22_REVIEW_VERSION: 1,
      WS22_PERFORMANCE_SCHEMA: 'launch-and-own/ws22-performance-report',
      WS22_PERFORMANCE_VERSION: 1,
      WS22_HANDOFF_SCHEMA: 'launch-and-own/ws22-release-handoff',
      WS22_HANDOFF_VERSION: 1
    })
  })
]);

// Historical M4 acceptance baseline pinned from the original committed WS22
// release handoff (preserved byte-for-byte from the accepted M4 revision).
// Later byte-changing milestones must not rewrite this owner-approval binding;
// they version their regenerated evidence as a separate candidate baseline.
export const WS23_M4_ACCEPTED_BASELINE = Object.freeze({
  schema: 'launch-and-own/ws23-m4-baseline',
  version: 1,
  status: 'ready-for-owner-release-review',
  selfApproved: false,
  ownerReleaseApprovalRequired: true,
  acceptanceRecorded: false,
  matrixDigest: '1eedae7022481484',
  reviewDigest: '1d6bbcc17611d561608a411ec201921c5f29f9e8022bf967d33acc8195c0885f',
  performanceDigest: '6f2321cb3d68da422eb9cbad52b01925cd02eb3640e4c33c5b781a0b7d664f92',
  handoffDigest: '652208db6de161e068148066ed9d24d1f738408246f2e95f710256ba2669ce2a',
  catalogRevision: Object.freeze({
    ws17RegistryId: 'launch-and-own/ws17-reconciled-registry',
    ws17RegistrySchema: 'launch-and-own/module-registry',
    ws17RegistryVersion: 1,
    ws17RegistryDigest: '91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405',
    ws17CatalogDigest: '5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5',
    variantCount: 35,
    familyCount: 18,
    ws20CatalogDigest: 'bcd76831dab6cdfe82f9838a492ed5f6ff91d854439a3f666463fce72e38a747',
    ws20ConfigDigest: '92eb5b2fecc7121ecd19baf0989599a480efcebe0698786a7130f6cf519919ef',
    ws20RegistryDigest: '67f30aef4af55e389cb9a5b1eae1ae28d8cf49472a114766eae393d6c83f17eb',
    ws20PreviewDigest: '3026128d240d420ab0ac22ecbf737983a664b60522968a7022d46287746bc4b1',
    bundledSiteIds: Object.freeze([
      'industry-nonprofit',
      'industry-home-services',
      'industry-wellness-creator',
      'industry-professional-services',
      'site-multi-page-fieldnote',
      'site-single-page-signal'
    ]),
    deviceWidths: Object.freeze([
      Object.freeze({ id: 'mobile', label: 'Mobile', width: 375, height: 900 }),
      Object.freeze({ id: 'tablet', label: 'Tablet', width: 768, height: 1024 }),
      Object.freeze({ id: 'desktop', label: 'Desktop', width: 1440, height: 1000 })
    ]),
    breakpoints: Object.freeze({ narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 })
  })
});

// Versioned WS35 candidate baseline for the regenerated WS22 evidence bytes
// (shared phone Menu navigation and single-slide hero.slider). It is a
// candidate only: selfApproved=false and acceptanceRecorded=false. Fresh owner
// release approval must bind to this exact handoff digest and catalog revision;
// an approval bound to WS23_M4_ACCEPTED_BASELINE never carries over.
export const WS23_M4_WS35_CANDIDATE = Object.freeze({
  schema: 'launch-and-own/ws23-m4-candidate',
  version: 1,
  candidateId: 'WS35',
  status: 'ready-for-owner-release-review',
  selfApproved: false,
  ownerReleaseApprovalRequired: true,
  acceptanceRecorded: false,
  matrixDigest: '68762ad10c4b1025',
  reviewDigest: '3fa5cb8ae88643ce597ceb05a178a990ec32c662c1e0cff609aaea6638c0ae15',
  performanceDigest: '9fc76df003fc6d655298440e99e4e3a7cd66589a6141a7ef8729b7db101e1068',
  handoffDigest: '9eeaff1fe8a6cba97b027f15dd7af81aa56cd4f9e26dbbf92592e6178f8685f3',
  catalogRevision: Object.freeze({
    ws17RegistryId: 'launch-and-own/ws17-reconciled-registry',
    ws17RegistrySchema: 'launch-and-own/module-registry',
    ws17RegistryVersion: 1,
    ws17RegistryDigest: '91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405',
    ws17CatalogDigest: '5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5',
    variantCount: 35,
    familyCount: 18,
    ws20CatalogDigest: '8afcdb65f5191c4081b0922a64f550bac3006eea35957bab260d37d638d42f23',
    ws20ConfigDigest: '36c3d116f6679e10f33875a02e6b7791d3f3fdea2fdf4b427862e4415732de61',
    ws20RegistryDigest: '64dfc23dafa8c077c2882d3f7fc9fd7cba0f784c5150a4cebc2e1935fbb0bb84',
    ws20PreviewDigest: '473ef9bd25397382084f2eaa0fca2fc7fd2c550b09644146aa44c762111b76a7',
    bundledSiteIds: Object.freeze([
      'industry-nonprofit',
      'industry-home-services',
      'industry-wellness-creator',
      'industry-professional-services',
      'site-multi-page-fieldnote',
      'site-single-page-signal'
    ]),
    deviceWidths: Object.freeze([
      Object.freeze({ id: 'mobile', label: 'Mobile', width: 375, height: 900 }),
      Object.freeze({ id: 'tablet', label: 'Tablet', width: 768, height: 1024 }),
      Object.freeze({ id: 'desktop', label: 'Desktop', width: 1440, height: 1000 })
    ]),
    breakpoints: Object.freeze({ narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 })
  })
});

// Versioned WS36 candidate baseline (one shared local stylesheet per site).
// An approval bound to the historical or WS35 baseline never carries over.
export const WS23_M4_WS36_CANDIDATE = Object.freeze({
  schema: 'launch-and-own/ws23-m4-candidate',
  version: 1,
  candidateId: 'WS36',
  status: 'ready-for-owner-release-review',
  selfApproved: false,
  ownerReleaseApprovalRequired: true,
  acceptanceRecorded: false,
  matrixDigest: '7a755baea1c7fb02',
  reviewDigest: '31fc8b69353bea3be778b2809dd14e47134c596e302f14db0c2a317315f0d674',
  performanceDigest: '6392b1ae7f2735eb5c94f770e4372b97a1203d0c1f152de342d683e7b63412e7',
  handoffDigest: 'b650ba8dfd9d885d1ff72fe6adb95727fae698ae3015ae02375d5ee822c8c11a',
  catalogRevision: Object.freeze({
    ws17RegistryId: 'launch-and-own/ws17-reconciled-registry',
    ws17RegistrySchema: 'launch-and-own/module-registry',
    ws17RegistryVersion: 1,
    ws17RegistryDigest: '91d372772d133fe2024ee94f76375ee9973407e0d7d43d44bf560d294ecef405',
    ws17CatalogDigest: '5e68de7b08a72a2fad7c626e4cad143c035d0d4406c99c31f3a23ed6b0c355b5',
    variantCount: 35,
    familyCount: 18,
    ws20CatalogDigest: '7d5d3ac6328c9e3841f9cf8f551fc742ebcc425ae78c02132365bc39367fda82',
    ws20ConfigDigest: '0c39a3ba842586d4871eadff19bdae45f6e33d7819396a4d4ffba9f6dabf54eb',
    ws20RegistryDigest: 'f24a13446bdf92fcb7d584866de23556146501f6ceabb1fd298e105b5ac028e6',
    ws20PreviewDigest: 'ead2f510127634754292ca3c1fa415d9a802a38c0be14887f000f893ce6b34e2',
    bundledSiteIds: Object.freeze([
      'industry-nonprofit',
      'industry-home-services',
      'industry-wellness-creator',
      'industry-professional-services',
      'site-multi-page-fieldnote',
      'site-single-page-signal'
    ]),
    deviceWidths: Object.freeze([
      Object.freeze({ id: 'mobile', label: 'Mobile', width: 375, height: 900 }),
      Object.freeze({ id: 'tablet', label: 'Tablet', width: 768, height: 1024 }),
      Object.freeze({ id: 'desktop', label: 'Desktop', width: 1440, height: 1000 })
    ]),
    breakpoints: Object.freeze({ narrowMaxPx: 640, mediumMinPx: 720, wideMinPx: 1024 })
  })
});

// The baseline used to verify committed/live M4 evidence and accept fresh
// owner approvals for the current candidate revision. Historical baseline
// approvals remain pinned to WS23_M4_ACCEPTED_BASELINE and are refused here.
export const WS23_M4_ACTIVE_BASELINE = WS23_M4_WS36_CANDIDATE;

export const WS23_M4_APPROVAL_BASELINES = Object.freeze({
  historical: WS23_M4_ACCEPTED_BASELINE,
  ws35: WS23_M4_WS35_CANDIDATE,
  ws36: WS23_M4_WS36_CANDIDATE
});

export const WS23_M2_ACCEPTANCE_POLICY = Object.freeze({
  schema: 'launch-and-own/ws23-m2-acceptance-policy',
  version: 1,
  proofSchema: 'launch-and-own/ws10-integration-proof',
  proofVersion: 1,
  ownerAcceptanceSchema: 'launch-and-own/ws10-owner-acceptance',
  ownerAcceptanceVersion: 1,
  decisions: Object.freeze(['approved', 'changes-requested', 'rejected']),
  committedProofPath: null,
  committedAcceptancePath: null,
  liveStatusWithoutRecord: 'pending-owner-acceptance',
  policy:
    'No WS10 integration proof or owner acceptance record is committed to this repository. Live verification conservatively reports pending-owner-acceptance and never fabricates owner approval. When a proof and separate owner acceptance record are supplied, verification delegates to the live WS10 validators and refuses stale/substituted commits, digests, non-approval decisions, secrets and callback-like fields. Acceptance also requires the reviewed commit and proof digest to be supplied separately, and the verification report does not pass until it is recorded.',
  acceptanceRequiresSeparateOwnerRecord: true,
  callbackPolicy: 'Verification accepts no provider, export, file-write or mutation callback and invokes no callback-like fields.'
});

export const WS23_M4_ACCEPTANCE_POLICY = Object.freeze({
  schema: 'launch-and-own/ws23-m4-acceptance-policy',
  version: 1,
  reviewSchema: 'launch-and-own/ws22-integration-review',
  reviewVersion: 1,
  performanceSchema: 'launch-and-own/ws22-performance-report',
  performanceVersion: 1,
  handoffSchema: 'launch-and-own/ws22-release-handoff',
  handoffVersion: 1,
  evidenceDir: 'packages/site-spec/test/ws22-independent/evidence',
  expectedStatus: 'ready-for-owner-release-review',
  ownerApprovalSchema: 'launch-and-own/ws23-m4-owner-release-approval',
  ownerApprovalVersion: 1,
  ownerApprovalFields: Object.freeze([
    'schema', 'version', 'reviewer', 'role', 'decision', 'recordedAt', 'handoffDigest', 'catalogRevision', 'notes'
  ]),
  historicalBaseline: WS23_M4_ACCEPTED_BASELINE,
  activeBaseline: WS23_M4_ACTIVE_BASELINE,
  historicalApprovalCarriesOver: false,
  freshOwnerApprovalRequiredForChangedBytes: true,
  policy:
    'M4 acceptance evidence is verified against the live WS20 preview, WS21 matrix and recomputed WS22 review/performance/handoff digests. The historical accepted M4 baseline (WS23_M4_ACCEPTED_BASELINE) is preserved unchanged; byte-changing candidates such as WS35 and WS36 are versioned separately (WS23_M4_WS35_CANDIDATE, WS23_M4_WS36_CANDIDATE) and live verification pins the active candidate. The handoff must remain ready-for-owner-release-review with selfApproved=false, acceptanceRecorded=false and ownerReleaseApprovalRequired=true; stale, substituted, tampered or self-approving evidence is refused. M4 is accepted only with a separate owner release approval record bound to the exact active handoff digest and catalog revision; a prior baseline approval never carries over, none is committed and the automated WS22 reviewer cannot sign it.'
});

// Recorded existing boundaries and their exact baseline file SHA-256 digests.
// Files marked `preserved-unchanged` must remain byte-identical while M5 adds
// the opt-in native site-spec adapter path. `markers` document the public
// behavior each boundary relies on so a changed or substituted file is caught
// even before hash comparison.
export const WS23_BOUNDARIES = Object.freeze([
  Object.freeze({
    id: 'manual-site',
    title: 'Manual site/brief entry and legacy v1 renderer',
    status: 'preserved-unchanged',
    requirement:
      'Manual site entry from the hosted onboarding form and legacy v1 single-page/multi-page renderer stay on their existing path, with no AI/marketing dependency and no silent upgrade to v2 site-spec.',
    entryPoints: Object.freeze([
      'onboarding/worker.mjs (manual /preview, /review, /approve flows)',
      'site/render-site.mjs (normalizeSite, renderSite)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'site/render-site.mjs',
        markers: Object.freeze([
          'export function normalizeSite',
          'export function renderSite',
          'function bounded',
          'THEMES'
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'brief-copy-draft',
    title: 'Optional AI-assisted brief/copy draft',
    status: 'preserved-unchanged',
    requirement:
      'The optional Workers AI brief/copy draft remains behind aiDraftConfigured, returns only plain structured copy fields (tagline, about, services), keeps name/theme/contactEmail customer-supplied, treats model output as untrusted and never publishes directly.',
    entryPoints: Object.freeze([
      'site/draft-site.mjs (aiDraftConfigured, draftSiteFromBrief, SITE_DRAFT_SCHEMA)',
      'onboarding/worker.mjs (/draft)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'site/draft-site.mjs',
        markers: Object.freeze([
          'export const SITE_DRAFT_SCHEMA',
          'export function aiDraftConfigured',
          'export async function draftSiteFromBrief',
          'Treat all model values as untrusted',
          "response_format:{type:\"json_schema\",json_schema:SITE_DRAFT_SCHEMA}"
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'offline-exporter',
    title: 'Offline preview exporter and loopback preview server',
    status: 'preserved-unchanged',
    requirement:
      'scripts/export-preview.mjs renders the same HTML as the publication path using the legacy renderer, writes only to a brand-new output directory with exclusive create (flag wx), records exact page SHA-256/bytes and full bundle approval SHA-256, and states it is an offline preview not approval or deployment. serve-preview.mjs binds loopback only with fixed routes and no-store/nosniff/CSP headers.',
    entryPoints: Object.freeze([
      'scripts/export-preview.mjs (prepareLocalPreview, writeLocalPreview)',
      'scripts/serve-preview.mjs (createPreviewServer)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'scripts/export-preview.mjs',
        markers: Object.freeze([
          'export async function prepareLocalPreview',
          'export async function writeLocalPreview',
          'launch-and-own-local-preview-v1',
          'This is an offline site preview, not an approved or deployed website.',
          'siteBundleApprovalSha256',
          'flag:"wx"'
        ])
      }),
      Object.freeze({
        path: 'scripts/serve-preview.mjs',
        markers: Object.freeze([
          'export function createPreviewServer',
          '127.0.0.1',
          'Cache-Control',
          "default-src 'none'",
          'isSymbolicLink'
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'zip-import',
    title: 'Static website ZIP import, artifact staging and isolated ZIP preview',
    status: 'preserved-and-separate',
    requirement:
      'Uploaded ZIP websites keep the existing extraction/path/size limits (6 MiB ZIP, 8 MiB site, 2 MiB/file, 128 files), immutable manifest digest, staged draft/approved R2 artifacts and isolated preview Worker. ZIP imports remain a separate source path and are never converted into or merged with the native site-spec adapter.',
    entryPoints: Object.freeze([
      'onboarding/website-zip.mjs (extractWebsiteZip, isSitePath)',
      'onboarding/zip-artifacts.mjs (stageZip, loadApprovedZip)',
      'onboarding/zip-preview-worker.mjs',
      'onboarding/zip-preview-access.mjs',
      'pipeline/provision-imported-site.mjs (pinImportedCommit)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'onboarding/website-zip.mjs',
        markers: Object.freeze([
          'export const MAX_ZIP_BYTES = 6 * 1024 * 1024',
          'export const MAX_SITE_BYTES = 8 * 1024 * 1024',
          'export const MAX_FILE_BYTES = 2 * 1024 * 1024',
          'export const MAX_SITE_FILES = 128',
          'export const isSitePath',
          'export async function extractWebsiteZip'
        ])
      }),
      Object.freeze({
        path: 'onboarding/zip-artifacts.mjs',
        markers: Object.freeze([
          'export async function stageZip',
          'export async function loadApprovedZip',
          'export async function readZipManifest',
          'sha256(JSON.stringify([1, files]))'
        ])
      }),
      Object.freeze({
        path: 'onboarding/zip-preview-worker.mjs',
        markers: Object.freeze([
          'sandbox allow-same-origin',
          'x-robots-tag',
          '/_open',
          'verifyZipPreview',
          'cache-control'
        ])
      }),
      Object.freeze({
        path: 'onboarding/zip-preview-access.mjs',
        markers: Object.freeze([
          'export function zipPreviewConfigured',
          'export async function createZipPreview',
          'export async function verifyZipPreview'
        ])
      }),
      Object.freeze({
        path: 'pipeline/provision-imported-site.mjs',
        markers: Object.freeze([
          'export async function pinImportedCommit',
          'function approvedTree',
          'async function inspectTree',
          "'public/' + path"
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'exact-preview',
    title: 'Exact preview and full-bundle approval digest',
    status: 'preserved-and-separate',
    requirement:
      'The legacy multi-page bundle approval SHA-256 binds exact ordered [path, html] pairs; provision-site requires it before any provider call for multi-page sites; isolated ZIP preview serves exact uploaded files under capability tickets; WS19/WS20 exact site-spec previews remain offline local previews, not publication.',
    entryPoints: Object.freeze([
      'site/render-site-bundle.mjs (renderSiteBundle, siteBundleApprovalSha256)',
      'onboarding/zip-preview-worker.mjs + onboarding/zip-preview-access.mjs',
      'scripts/serve-preview.mjs',
      'packages/site-spec/src/ws19-multi/index.mjs and ws20-local/index.mjs (offline exact preview)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'site/render-site-bundle.mjs',
        markers: Object.freeze([
          'export const BUNDLE_PATHS',
          'export function renderSiteBundle',
          'export async function siteBundleApprovalSha256'
        ])
      }),
      Object.freeze({
        path: 'onboarding/zip-preview-worker.mjs',
        markers: Object.freeze([
          'sandbox allow-same-origin',
          'verifyZipPreview',
          'x-robots-tag'
        ])
      }),
      Object.freeze({
        path: 'onboarding/zip-preview-access.mjs',
        markers: Object.freeze([
          'createZipPreview',
          'verifyZipPreview',
          'ZIP_PREVIEW_DOMAIN'
        ])
      }),
      Object.freeze({
        path: 'scripts/serve-preview.mjs',
        markers: Object.freeze([
          'ROUTES',
          '127.0.0.1',
          'default-src \'none\''
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'plan-digest',
    title: 'Provisioning plan and launch approval digest',
    status: 'preserved-unchanged',
    requirement:
      'planCustomer stays plan-only with deterministic names and stable formsReview approvalDigest; launch approvalSnapshot hashes the exact owned account/plan/html or ZIP artifact target ([1,...] or [2,...]) and approveJob only approves the exact session-owned preview digest. The native site-spec adapter must reuse this digest/approval boundary rather than create another.',
    entryPoints: Object.freeze([
      'pipeline/plan-customer.mjs (planCustomer)',
      'onboarding/launch-jobs.mjs (approvalSnapshot, approveJob)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'pipeline/plan-customer.mjs',
        markers: Object.freeze([
          'export function planCustomer',
          "mode: 'plan-only'",
          'approvalDigest:',
          'function stableJson'
        ])
      }),
      Object.freeze({
        path: 'onboarding/launch-jobs.mjs',
        markers: Object.freeze([
          'export async function approvalSnapshot',
          'export async function approveJob',
          'sha256(JSON.stringify([2, ...target]))',
          'sha256(JSON.stringify([1, ...target, html]))',
          'HAS_APPROVAL'
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'github-cloudflare-publication',
    title: 'GitHub repository and Cloudflare Pages publication and verification',
    status: 'preserved-unchanged',
    requirement:
      'Publication stays on the single existing guarded path: applyWebsite validates rendered bytes before provider mutation, preserves existing files and marked starter tree, pins exact commit checkpoints, publishSiteFiles binds approvedDigest/approvedBaseSha, launchWebsite computes expected homepage SHA-256 before mutation and waitForWebsite verifies the exact GitHub production commit and served HTML bytes on Cloudflare.',
    entryPoints: Object.freeze([
      'pipeline/provision-site.mjs (applyWebsite)',
      'pipeline/verify-site.mjs (verifyWebsite, waitForWebsite)',
      'pipeline/launch-site.mjs (launchWebsite)',
      'pipeline/publish-site-files.mjs (publishSiteFiles)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'pipeline/provision-site.mjs',
        markers: Object.freeze([
          'export async function applyWebsite',
          'siteBundleApprovalSha256',
          'approvedBundleSha256',
          'function checkStarterTree',
          'function requireApprovedHomepage'
        ])
      }),
      Object.freeze({
        path: 'pipeline/verify-site.mjs',
        markers: Object.freeze([
          'export async function verifyWebsite',
          'export async function waitForWebsite',
          'export async function responseMatchesBytes',
          'expectedCommitSha',
          'expectedHtmlSha256'
        ])
      }),
      Object.freeze({
        path: 'pipeline/launch-site.mjs',
        markers: Object.freeze([
          'export async function launchWebsite',
          'approvedHomepageSha256',
          'expectedCommitSha',
          'renderSiteBundle',
          'Cloudflare did not verify the expected GitHub production commit'
        ])
      }),
      Object.freeze({
        path: 'pipeline/publish-site-files.mjs',
        markers: Object.freeze([
          'export async function publishSiteFiles',
          'approvedDigest',
          'approvedBaseSha',
          'class SiteFilesRefused'
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'maintenance',
    title: 'Post-launch maintenance, PR-only updates and managed-tree guards',
    status: 'preserved-unchanged',
    requirement:
      'Maintenance stays preview → explicit approval → GitHub PR → human merge → deployment verification. proposeWebsiteUpdate requires explicitlyApproved, matching approvedHtmlSha256 and exact expectedBaseCommitSha, checks ownership/private managed marker, stages only public/index.html on a deterministic branch and never merges or publishes. Site-file proposals, reviewed reverts, update reads and managed-tree preflight remain the existing guarded path.',
    entryPoints: Object.freeze([
      'pipeline/propose-site-update.mjs (previewWebsiteUpdate, proposeWebsiteUpdate)',
      'pipeline/managed-site-tree-preflight.mjs (preflightManagedSiteUpdateTree)',
      'pipeline/site-files-proposal.mjs (buildSiteFilesProposal)',
      'pipeline/reviewed-homepage-revert.mjs (buildReviewedHomepageRevert)',
      'pipeline/site-update-read.mjs (readManagedSiteBase, readApprovedUpdatePr)'
    ]),
    files: Object.freeze([
      Object.freeze({
        path: 'pipeline/propose-site-update.mjs',
        markers: Object.freeze([
          'export async function previewWebsiteUpdate',
          'export async function proposeWebsiteUpdate',
          'explicitlyApproved',
          'approvedHtmlSha256',
          'expectedBaseCommitSha'
        ])
      }),
      Object.freeze({
        path: 'pipeline/managed-site-tree-preflight.mjs',
        markers: Object.freeze([
          'export class ManagedTreePreflightError',
          'export async function preflightManagedSiteUpdateTree'
        ])
      }),
      Object.freeze({
        path: 'pipeline/site-files-proposal.mjs',
        markers: Object.freeze([
          'export async function buildSiteFilesProposal'
        ])
      }),
      Object.freeze({
        path: 'pipeline/reviewed-homepage-revert.mjs',
        markers: Object.freeze([
          'export async function gitBlobSha',
          'export async function buildReviewedHomepageRevert'
        ])
      }),
      Object.freeze({
        path: 'pipeline/site-update-read.mjs',
        markers: Object.freeze([
          'export async function readManagedSiteBase',
          'export async function readApprovedUpdatePr'
        ])
      })
    ])
  }),
  Object.freeze({
    id: 'native-site-spec-adapter',
    title: 'New native site-spec adapter (opt-in, default disabled)',
    status: 'opt-in-disabled-unwired',
    requirement:
      'A new native site-spec adapter contract is defined behind an explicit opt-in configuration and is default disabled. It accepts only source "site-spec", keeps imported ZIP separate and unchanged (refuses conversion/merging), reuses existing plan digest, exact preview and GitHub/Cloudflare publication contracts, and is not wired into any production route, Worker import, Wrangler key/binding, migration or release-matrix surface. Later WS24-WS28 slices remain unimplemented here.',
    entryPoints: Object.freeze([
      'packages/site-spec/src/ws23-verify/adapter.js (validateNativeSiteSpecAdapterConfig, resolveNativeSiteSpecAdapter)'
    ]),
    files: Object.freeze([])
  })
]);

export const WS23_BOUNDARY_IDS = Object.freeze(WS23_BOUNDARIES.map(entry => entry.id));

// Exact SHA-256 baseline for every existing boundary file listed above.
export const WS23_BOUNDARY_DIGESTS = Object.freeze({
  'site/render-site.mjs': '17ca221d53b40d3da786623f580f0ec39bf44117abd4562da73deb2d17789db0',
  'site/draft-site.mjs': 'a3dca386856c50e4575d3fe24916cba1496cf6a043e4a5b9ba66f0fb559d5615',
  'site/render-site-bundle.mjs': '4c3a660a088d781364fcee3909164aa973c08851bf8e9838a2bc24986cf5c317',
  'scripts/export-preview.mjs': '730109dee6edc65837913fa466ec27c363009ff6b01a1aae9ac448ccbfe216a4',
  'scripts/serve-preview.mjs': 'e81419ec8e1b9f8c4c9e682ce3c589273541fddfbf4e83bd1bc9ace57fadf911',
  'onboarding/website-zip.mjs': 'e93f3d7ac048ac0e0fb2d26ac915ffe438f57baa1710495f24de5d72953f3b94',
  'onboarding/zip-artifacts.mjs': 'fafbdf9032617549ebb0238651a25344e5f145b75b90fb97af9fb3e7ae462ef4',
  'onboarding/zip-preview-worker.mjs': '8f870460fed2abc3b68cf7bea6ac88cdac13eaa53f8c189cdd7600f5aa9d6d2c',
  'onboarding/zip-preview-access.mjs': 'a6e9833cc2af90390aef3413a308817f2211119f2c8c74997357ea4ea520b090',
  'pipeline/provision-imported-site.mjs': '1798dc3570ef37f811a17164724558694795234cc21f86e749120c9274c1b751',
  'pipeline/plan-customer.mjs': '400550b5a9d04a5cc57d4027166ffda782b7b36d5c82e715746e972ee410893b',
  'onboarding/launch-jobs.mjs': '0eb142a78148ad79cc9e98d8d330b64ee01c9fd2db8a4195f49039008604ca81',
  'pipeline/provision-site.mjs': 'dd64b3a33610ab16301ecf37e37577e1123d4ab63df2d27fe5052521aeabf9fd',
  'pipeline/verify-site.mjs': '778666721028c627a3649cfe6e789387fdefaf109b02a0c8f2eb8d7f9af9e284',
  'pipeline/launch-site.mjs': '11c1677109ca843438686dec3df018b0384e804788d52c7780de2e1351a13cc4',
  'pipeline/publish-site-files.mjs': '7ba00e03aec2f6cd6a75a8d5dddd8ea68c4133567aaec6c40de3bb4988a30d4e',
  'pipeline/propose-site-update.mjs': '24b1ca76f55ca87734cc533ebba5ea0a16e032da2937193df936f596c9a44864',
  'pipeline/managed-site-tree-preflight.mjs': '51eda58ccf9e3fd48b7531cf23e0615946a5c2325c7a6336d2ec2ed8ac08f323',
  'pipeline/site-files-proposal.mjs': '7937eed9dc1c404bd8f892b046c2f07703aa556b56a42222ac5ac734d3a22cfb',
  'pipeline/reviewed-homepage-revert.mjs': '63d5721e53e716ea9c22a962a538446eadbeb94821d103460a77675b3cab2112',
  'pipeline/site-update-read.mjs': '46bdee25a97006b5009b161471d6b114e61d29df4ec6d60b81e8e6443b7d640e'
});

// Production files that must stay free of the native adapter wiring. These
// are inspected for required existing markers and forbidden M5 adapter tokens
// rather than pinned by full hash so legitimate provider fixes outside M5 are
// not coupled to WS23.
export const WS23_PRODUCTION_ISOLATION = Object.freeze({
  worker: Object.freeze({
    path: 'onboarding/worker.mjs',
    requiredMarkers: Object.freeze([
      "from '../site/render-site.mjs'",
      "from '../site/draft-site.mjs'",
      'normalizeSite',
      'renderSite',
      'draftSiteFromBrief',
      'aiDraftConfigured',
      'extractWebsiteZip',
      'stageZip',
      'loadZipFiles',
      'approvalSnapshot',
      'approveJob',
      'planCustomer'
    ]),
    forbiddenTokens: Object.freeze([
      'ws23',
      'native-site-spec',
      'nativeSiteSpec',
      'packages/site-spec'
    ])
  }),
  wrangler: Object.freeze({
    path: 'onboarding/wrangler.jsonc',
    expected: Object.freeze({
      name: 'launch-and-own-onboarding-beta',
      main: 'worker.mjs',
      compatibility_date: '2026-11-21',
      routes: Object.freeze([Object.freeze({ pattern: 'onboard.360web.cloud', custom_domain: true })]),
      assetsDirectory: '../vendor/launch-and-own-site-editor',
      assetsBinding: 'ASSETS',
      d1Binding: 'DB',
      d1MigrationsDir: 'migrations',
      r2Binding: 'ZIP_ARTIFACTS'
    }),
    forbiddenTokens: Object.freeze([
      'ws23',
      'native-site-spec',
      'NATIVE_SITE_SPEC',
      'WS23'
    ])
  }),
  releaseMatrix: Object.freeze({
    path: 'distribution/release-matrix.json',
    forbiddenTokens: Object.freeze([
      'ws23',
      'native-site-spec',
      'nativeSiteSpec'
    ])
  }),
  router: Object.freeze({
    path: 'packages/site-spec/src/router.mjs',
    requiredMarkers: Object.freeze([
      'export function createRouter',
      'export const router = createRouter()',
      'export function listAreas',
      'export function resolveArea'
    ]),
    forbiddenTokens: Object.freeze([
      'ws23',
      'native-site-spec',
      'ws24',
      'ws25'
    ])
  }),
  packageConfig: Object.freeze({
    path: 'packages/site-spec/config.mjs',
    requiredMarkers: Object.freeze([
      'areas: Object.freeze([])'
    ]),
    forbiddenTokens: Object.freeze([
      'ws23',
      'native-site-spec'
    ])
  })
});

export const WS23_ACCEPTANCE_DOCS = Object.freeze([
  Object.freeze({
    id: 'm2-wiring',
    path: 'docs/M2_ENGINE_WIRING.md',
    markers: Object.freeze([
      'M2_ENGINE_WIRING.md',
      'wired offline',
      'owner acceptance remains pending',
      'tests/m2-engine-wiring-check.mjs'
    ])
  }),
  Object.freeze({
    id: 'm4-wiring',
    path: 'docs/M4_WEBSITE_WIRING.md',
    markers: Object.freeze([
      'M4_WEBSITE_WIRING.md',
      'wired offline',
      'ready-for-owner-release-review',
      WS23_M4_ACCEPTED_BASELINE.handoffDigest
    ])
  })
]);

// Opt-in native site-spec adapter configuration. Default is disabled; enabling
// requires an explicit validated configuration object. Imported ZIP sources
// are refused and remain on their separate unchanged path.
export const WS23_NATIVE_ADAPTER_DEFAULT_CONFIG = Object.freeze({
  schema: WS23_NATIVE_ADAPTER_SCHEMA,
  version: WS23_NATIVE_ADAPTER_VERSION,
  enabled: false,
  adapter: 'native-site-spec',
  source: 'site-spec',
  importedZip: 'separate-unchanged',
  allowImportedZipConversion: false,
  publication: 'existing-github-cloudflare',
  preview: 'exact-offline'
});

export const WS23_NATIVE_ADAPTER_ALLOWED_KEYS = Object.freeze([
  'schema',
  'version',
  'enabled',
  'adapter',
  'source',
  'importedZip',
  'allowImportedZipConversion',
  'publication',
  'preview'
]);

export const WS23_NATIVE_ADAPTER_FUTURE_SLICES = Object.freeze([
  Object.freeze({
    id: 'WS24',
    implemented: false,
    scope: 'Security/ownership review of untrusted AI structured data, validated module/URL/asset selections, private preview isolation, safe output paths and exact artifact/approval boundary'
  }),
  Object.freeze({
    id: 'WS25',
    implemented: false,
    scope: 'Approved offline adapter from onboarding/business brief to site-spec using the existing AI provider abstraction when enabled, structured data only; manual config works without AI'
  }),
  Object.freeze({
    id: 'WS26',
    implemented: false,
    scope: 'Deterministic generation and exact preview from approved modular output with route/asset inclusion, content/build hash manifest and reproducible preview bytes'
  }),
  Object.freeze({
    id: 'WS27',
    implemented: false,
    scope: 'Standalone customer-owned source and static build export using existing static ZIP/publication contracts with path/size/secret/asset allowlists'
  }),
  Object.freeze({
    id: 'WS28',
    implemented: false,
    scope: 'Optional contact integration adapter using existing approved forms/toolkit interfaces when configured, with honest unconfigured/demo states and mocked tests only'
  })
]);

export const WS23_ALLOWED_PATHS = Object.freeze({
  schema: 'launch-and-own/ws23-allowed-paths',
  version: 1,
  ownedGlobs: Object.freeze([
    'packages/site-spec/src/ws23-verify/**',
    'packages/site-spec/test/ws23-verify/**'
  ]),
  ownedDirectories: Object.freeze([
    'packages/site-spec/src/ws23-verify',
    'packages/site-spec/test/ws23-verify'
  ]),
  sharedPathsRequiringWiringStream: Object.freeze([
    'packages/site-spec/src/index.mjs',
    'packages/site-spec/package.json',
    'packages/site-spec/src/ws10-independent/review.mjs',
    'packages/site-spec/test/scaffold/skeleton.test.mjs',
    'docs/M5_WEBSITE_WIRING.md',
    'docs/README.md',
    'README.md',
    'AGENTS.md',
    'tests/m5-website-wiring-check.mjs'
  ]),
  productionPathsUntouched: Object.freeze([
    'onboarding/worker.mjs',
    'onboarding/wrangler.jsonc',
    'onboarding/migrations/**',
    'distribution/release-matrix.json',
    ...Object.keys(WS23_BOUNDARY_DIGESTS)
  ]),
  writes: Object.freeze([]),
  policy:
    'WS23 writes only under its two owned globs. All other paths, including shared package/index/docs/CI files and every production boundary file, are read-only for this slice; the wiring stream applies WS23_WIRING_PATCH after scope review.'
});

export const WS23_ROLLBACK_PLAN = Object.freeze({
  schema: WS23_ROLLBACK_SCHEMA,
  version: WS23_ROLLBACK_VERSION,
  notice:
    'Rollback plan for the offline WS23 verification slice only. No production resources, provider resources, data, D1 migrations or release-matrix entries were created, so production rollback is not required.',
  productionSideEffects: false,
  productionRollbackRequired: false,
  dataRollbackRequired: false,
  providerCleanupRequired: false,
  defaultAdapterEnabled: false,
  allowedPathsOnly: true,
  steps: Object.freeze([
    Object.freeze({
      order: 1,
      id: 'keep-adapter-disabled',
      action: 'Confirm the native site-spec adapter stays disabled (omitted/default config is disabled); no production runtime reads the config.',
      paths: Object.freeze(['packages/site-spec/src/ws23-verify/adapter.js']),
      verification: 'node packages/site-spec/src/ws23-verify/cli.js adapter',
      destroysData: false
    }),
    Object.freeze({
      order: 2,
      id: 'reverse-wiring',
      action: 'Revert the WS23 wiring patch applied by the wiring stream: remove the src/index.mjs re-export, package.json ./ws23 export and ws23 script, WS10 allowlist addition, skeleton expectations and M5 wiring record/check.',
      paths: Object.freeze([
        'packages/site-spec/src/index.mjs',
        'packages/site-spec/package.json',
        'packages/site-spec/src/ws10-independent/review.mjs',
        'packages/site-spec/test/scaffold/skeleton.test.mjs',
        'docs/M5_WEBSITE_WIRING.md',
        'tests/m5-website-wiring-check.mjs'
      ]),
      verification: 'node --test packages/site-spec/test/scaffold/skeleton.test.mjs tests/m2-engine-wiring-check.mjs tests/m4-website-wiring-check.mjs',
      destroysData: false
    }),
    Object.freeze({
      order: 3,
      id: 'remove-owned-slice',
      action: 'If abandoning WS23 entirely, remove only the two owned directories; all removal is reversible from Git history.',
      paths: Object.freeze([
        'packages/site-spec/src/ws23-verify',
        'packages/site-spec/test/ws23-verify'
      ]),
      verification: 'test ! -e packages/site-spec/src/ws23-verify && test ! -e packages/site-spec/test/ws23-verify',
      destroysData: false
    }),
    Object.freeze({
      order: 4,
      id: 'verify-existing-boundaries',
      action: 'Confirm every recorded existing manual/brief/ZIP/exporter/preview/plan/publication/maintenance boundary file still matches its pinned baseline SHA-256 and production files mention no WS23 native adapter wiring.',
      paths: Object.freeze(Object.keys(WS23_BOUNDARY_DIGESTS)),
      verification: 'node packages/site-spec/src/ws23-verify/cli.js rollback',
      destroysData: false
    })
  ]),
  verificationCommands: Object.freeze([
    'node --test packages/site-spec/test/ws23-verify/*.test.mjs',
    'node packages/site-spec/src/ws23-verify/cli.js map',
    'node packages/site-spec/src/ws23-verify/cli.js adapter',
    'node packages/site-spec/src/ws23-verify/cli.js rollback',
    'npm --prefix packages/site-spec test',
    'npm test',
    'npm run qa:distribution'
  ])
});

// Proposed wiring patch for the wiring stream. WS23 does not edit shared files.
export const WS23_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    action: 'replace',
    what: 'Re-export the pure WS23 verification, boundary-map, opt-in adapter and rollback slice after the existing WS22 export.',
    before: "export * from './ws22-independent/index.mjs';\n",
    after: "export * from './ws22-independent/index.mjs';\nexport * from './ws23-verify/index.js';\n"
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    action: 'replace',
    what: 'Expose the pure WS23 export and scoped CLI script without adding dependencies or workspaces.',
    before: [
      '    "./ws22": "./src/ws22-independent/index.mjs"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws22": "node ./src/ws22-independent/cli.mjs"',
      '  }'
    ].join('\n'),
    after: [
      '    "./ws22": "./src/ws22-independent/index.mjs",',
      '    "./ws23": "./src/ws23-verify/index.js"',
      '  },',
      '  "scripts": {',
      '    "start": "node ./start.mjs",',
      '    "test": "node --test",',
      '    "ws22": "node ./src/ws22-independent/cli.mjs",',
      '    "ws23": "node ./src/ws23-verify/cli.js"',
      '  }'
    ].join('\n')
  }),
  Object.freeze({
    file: 'packages/site-spec/src/ws10-independent/review.mjs',
    action: 'replace',
    what: 'Allow the wired WS23 .js ESM sibling re-export in the package-core import allowlist without weakening unknown-import refusal. WS23 uses .js ESM files so the frozen WS22 M4 source-file-count evidence remains byte-exact.',
    before: 'const CORE_ALLOWED_SPECIFIER = /^(?:',
    after: 'const CORE_ALLOWED_SPECIFIER = /^(?:\\.\\/ws23-verify\\/[a-z0-9-]+\\.js|\\.\\.\\/ws23-verify\\/[a-z0-9-]+\\.js|'
  }),
  Object.freeze({
    file: 'docs/M5_WEBSITE_WIRING.md',
    action: 'create',
    what: 'Add the M5 wiring record linking WS23 sources (.js ESM files chosen so existing WS19/WS22 source-file-count evidence stays byte-exact), tests, allowed paths, boundary map, rollback plan and verification commands.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: 'tests/m5-website-wiring-check.mjs',
    action: 'create',
    what: 'Add the root wiring guard discovered by the existing tests/*-check.mjs npm test glob.',
    before: null,
    after: null
  }),
  Object.freeze({
    file: '.github/workflows/test.yml',
    action: 'none-required',
    what: 'The existing site-spec job runs node --test in packages/site-spec and automatically discovers test/ws23-verify/*.test.mjs.',
    before: null,
    after: null
  })
]);

export const WS23_DEPENDENCIES = Object.freeze({
  schema: 'launch-and-own/ws23-dependencies',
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
    'ws10-independent@1',
    'ws11-confirm@1',
    'ws12-shell@1',
    'ws13-service@1',
    'ws14-trust@1',
    'ws15-conversion@1',
    'ws16-people@1',
    'ws17-registry@1',
    'ws18-industry@1',
    'ws19-multi@1',
    'ws20-local@1',
    'ws21-run@1',
    'ws22-independent@1'
  ]),
  externalRuntimeDependencies: Object.freeze([]),
  packageDependenciesAdded: Object.freeze([]),
  buildStep: 'none',
  coreNodeBuiltins: false,
  coreDomGlobals: false,
  coreNetworkFetch: false,
  nodeOnlyAdapters: Object.freeze(['./repository.js', './cli.js']),
  providerCalls: Object.freeze([]),
  exportWrites: false,
  publicationActions: false,
  migrationAdded: false,
  releaseMatrixChanged: false,
  secondPublishingStack: false
});

export const WS23_CONTRACT = Object.freeze({
  schema: WS23_SCHEMA,
  version: WS23_VERSION,
  status: WS23_SCOPE.implementationStatus,
  productionWired: false,
  productionSideEffects: false,
  requirement:
    'Verify M2/M4 acceptance and exact contract versions; map existing manual site/brief/copy draft, offline exporter, ZIP import, exact-preview, plan digest, GitHub/Cloudflare publication and maintenance boundaries. Define new native site-spec adapter behind opt-in configuration; imported ZIP remains separate and unchanged. Record allowed paths and rollback plan.',
  notice: WS23_NOTICE,
  scope: WS23_SCOPE,
  boundaries: WS23_BOUNDARIES,
  boundaryDigests: WS23_BOUNDARY_DIGESTS,
  productionIsolation: WS23_PRODUCTION_ISOLATION,
  contractVersions: WS23_CONTRACT_VERSIONS,
  m2AcceptancePolicy: WS23_M2_ACCEPTANCE_POLICY,
  m4AcceptancePolicy: WS23_M4_ACCEPTANCE_POLICY,
  m4AcceptedBaseline: WS23_M4_ACCEPTED_BASELINE,
  m4Ws35Candidate: WS23_M4_WS35_CANDIDATE,
  m4Ws36Candidate: WS23_M4_WS36_CANDIDATE,
  m4ActiveBaseline: WS23_M4_ACTIVE_BASELINE,
  m4ApprovalBaselines: WS23_M4_APPROVAL_BASELINES,
  nativeAdapter: Object.freeze({
    defaultConfig: WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
    allowedKeys: WS23_NATIVE_ADAPTER_ALLOWED_KEYS,
    futureSlices: WS23_NATIVE_ADAPTER_FUTURE_SLICES
  }),
  allowedPaths: WS23_ALLOWED_PATHS,
  rollbackPlan: WS23_ROLLBACK_PLAN,
  wiringPatch: WS23_WIRING_PATCH
});

export const WS23_CI_INTEGRATION = Object.freeze({
  schema: 'launch-and-own/ws23-ci-integration',
  version: 1,
  ciEditRequired: false,
  discoveredTestGlob: 'packages/site-spec/test/ws23-verify/*.test.mjs',
  packageTestCommand: 'npm --prefix packages/site-spec test',
  rootTestCommand: 'npm test',
  verificationCommands: WS23_ROLLBACK_PLAN.verificationCommands
});
