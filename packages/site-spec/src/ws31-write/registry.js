// WS31 owner review registry (M6 hub #313, work thread #420).
//
// Pure deterministic builder. Summarizes the live reconciled catalog/registry,
// vertical presets, route fixtures, M0-M6 stream posture, CLI entry points and
// docs for owner review. No Node built-ins, filesystem writes, network calls or
// executable content.

import { freezeDeep } from '../ws23-verify/shared.js';
import {
  WS17_FAMILY_IDS,
  WS17_REGISTRY_ID,
  WS17_TOTAL_FAMILY_COUNT,
  WS17_TOTAL_VARIANT_COUNT,
  WS17_VARIANT_IDS
} from '../ws17-registry/index.mjs';
import { WS18_INDUSTRY_PRESETS } from '../ws18-industry/index.mjs';
import {
  WS19_PAGE_TYPES,
  WS19_ROUTE_PATTERNS
} from '../ws19-multi/index.mjs';
import {
  WS20_BREAKPOINTS,
  WS20_DEVICE_WIDTHS,
  WS20_LIMITS
} from '../ws20-local/index.mjs';
import { DEFAULT_MODULE_REGISTRY } from '../ws5-implement/index.mjs';
import {
  WS29_ROUTE_FIXTURES,
  WS29_VERTICAL_PRESETS
} from '../ws29-integration/contract.js';
import {
  WS22_PERFORMANCE_CONDITIONS_POLICY,
  WS22_PERFORMANCE_TARGETS,
  WS22_REPRESENTATIVE_LANDING_PAGES
} from '../ws22-independent/contract.mjs';
import {
  WS23_M4_ACCEPTED_BASELINE,
  WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
  WS23_ROLLBACK_PLAN
} from '../ws23-verify/contract.js';
import {
  WS25_AI_POLICY,
  WS25_APPROVED_SCOPE
} from '../ws25-approved/contract.js';
import {
  WS27_APPROVED_SCOPE,
  WS27_CONSENT_POLICY,
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SOURCE_PATHS
} from '../ws27-standalone/contract.js';
import {
  WS28_DEFAULT_CONFIG,
  WS28_PROVIDERS,
  WS28_SUPPORTED_PROVIDERS
} from '../ws28-contact/contract.js';
import {
  WS31_APPROVED_SCOPE,
  WS31_DELIVERABLES,
  WS31_NOTICE,
  WS31_REGISTRY_SCHEMA,
  WS31_REGISTRY_VERSION
} from './contract.js';

export const WS31_STREAM_POSTURE = Object.freeze([
  Object.freeze({
    milestone: 'M0',
    streams: Object.freeze(['WS1-READ', 'WS2-DEFINE', 'WS3-DEFINE']),
    status: 'contract-proposed-awaiting-owner',
    productionWired: false,
    notes: 'ADR-WS1-READ-001 and the WS2/WS3 contracts await owner approval; no renderer, route or production surface is mounted.'
  }),
  Object.freeze({
    milestone: 'M1',
    streams: Object.freeze(['WS4-design-system']),
    status: 'implemented-offline',
    productionWired: false,
    notes: 'Design system tokens and scoped primitives are offline library evidence.'
  }),
  Object.freeze({
    milestone: 'M2',
    streams: Object.freeze(['WS5-implement', 'WS6-implement', 'WS7-implement', 'WS8-implement', 'WS9-compose', 'WS10-independent']),
    status: 'implemented-offline-owner-acceptance-pending',
    productionWired: false,
    notes: 'Offline engine, compositions and independent review exist; WS23 records M2 owner acceptance pending with no committed proof/acceptance record.'
  }),
  Object.freeze({
    milestone: 'M3',
    streams: Object.freeze(['WS11-confirm', 'WS12-shell', 'WS13-service', 'WS14-trust', 'WS15-conversion', 'WS16-people', 'WS17-registry']),
    status: 'implemented-offline-owner-acceptance-pending',
    productionWired: false,
    notes: '35-variant / 18-family catalog is offline; WS15 contact form requires a declared approved adapter and WS11 plan cannot self-approve.'
  }),
  Object.freeze({
    milestone: 'M4',
    streams: Object.freeze(['WS18-industry', 'WS19-multi', 'WS20-local', 'WS21-run', 'WS22-independent']),
    status: 'implemented-offline-owner-approval-pending',
    productionWired: false,
    notes: 'Industry presets, multi-page composition, catalog/preview, visual QA and independent review are offline evidence; WS23 records M4 owner release approval pending.'
  }),
  Object.freeze({
    milestone: 'M5',
    streams: Object.freeze(['WS23-verify', 'WS24-security', 'WS25-approved', 'WS26-deterministic', 'WS27-standalone', 'WS28-contact']),
    status: 'implemented-offline-opt-in-default-disabled',
    productionWired: false,
    notes: 'Native adapter defaults disabled, contact defaults unconfigured, AI optional/manual, export exact-preview gated; no production route, Worker import, migration or provider call.'
  }),
  Object.freeze({
    milestone: 'M6',
    streams: Object.freeze(['WS29-integration', 'WS30-independent', 'WS31-write', 'WS32-owner-acceptance']),
    status: 'integration-qa-and-adversarial-review-offline-owner-review-ready',
    productionWired: false,
    notes: 'WS29 and WS30 evidence is offline; WS31 writes this owner review handoff; WS32 owner acceptance gate is pending and not auto-approved.'
  })
]);

export const WS31_CLI_ENTRY_POINTS = Object.freeze([
  Object.freeze({
    id: 'ws31-run',
    command: 'node packages/site-spec/src/ws31-write/cli.js run --summary',
    purpose: 'Generate and summarize the live owner review handoff (add --out <new-dir> to write the review bundle).',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'ws31-run-out',
    command: 'node packages/site-spec/src/ws31-write/cli.js run --out <new-dir>',
    purpose: 'Write handoff JSON/Markdown, registry, reports, exact preview example and extracted customer-owned source example into a brand-new directory only.',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'ws31-verify',
    command: 'node packages/site-spec/src/ws31-write/cli.js verify --out <bundle-dir> [--expected-commit <sha>]',
    purpose: 'Verify a generated handoff bundle: digest, exact commit, release-matrix pin, example manifest and preview/source hashes; refuses stale or substituted evidence.',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'ws31-help',
    command: 'node packages/site-spec/src/ws31-write/cli.js --help',
    purpose: 'Show CLI usage and the no-deployment/no-provider boundary.',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'ws31-tests',
    command: 'node --test packages/site-spec/test/ws31-write/*.test.mjs',
    purpose: 'Run the WS31 offline test suite (live handoff, examples, verification refusals, CLI).',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'ws29-integration',
    command: 'node packages/site-spec/src/ws29-integration/cli.js run --summary',
    purpose: 'Run the WS29 integration QA harness over four vertical presets, routes, preview/export manifests, clean build and negative probes.',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'ws30-adversarial-review',
    command: 'node --test packages/site-spec/test/ws30-independent/*.test.mjs',
    purpose: 'Run the WS30 independent adversarial review (tenant/account, stale approval, archive privacy, contact unavailable, duplicate confirmation).',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'site-spec-package',
    command: 'npm --prefix packages/site-spec test',
    purpose: 'Run the full site-spec package regression suite.',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'repository-test',
    command: 'npm test',
    purpose: 'Run the repository regression suite including onboarding, distribution checks and root wiring checks.',
    network: false,
    mutatesExistingFiles: false
  }),
  Object.freeze({
    id: 'distribution-gate',
    command: 'npm run qa:distribution',
    purpose: 'Run the distribution release gate checks without changing distribution/release-matrix.json.',
    network: false,
    mutatesExistingFiles: false
  })
]);

export const WS31_DOC_ENTRY_POINTS = Object.freeze([
  Object.freeze({
    path: 'packages/site-spec/src/ws31-write/README.md',
    title: 'WS31 owner review handoff slice guide',
    kind: 'owned-slice-readme',
    existsInThisSlice: true
  }),
  Object.freeze({
    path: 'packages/site-spec/src/ws29-integration/README.md',
    title: 'WS29 integration QA guide',
    kind: 'offline-slice-readme',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'packages/site-spec/src/ws30-independent/README.md',
    title: 'WS30 independent adversarial review notes',
    kind: 'offline-slice-readme',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'docs/M0_DEFINE_WIRING.md',
    title: 'M0 define contracts wiring record',
    kind: 'existing-wiring-record',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'docs/M2_ENGINE_WIRING.md',
    title: 'M2 engine wiring record',
    kind: 'existing-wiring-record',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'docs/M3_CATALOG_WIRING.md',
    title: 'M3 catalog wiring record',
    kind: 'existing-wiring-record',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'docs/M4_WEBSITE_WIRING.md',
    title: 'M4 website wiring record',
    kind: 'existing-wiring-record',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'docs/M5_WEBSITE_WIRING.md',
    title: 'M5 website integration and standalone export wiring record',
    kind: 'existing-wiring-record',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'docs/M6_WEBSITE_WIRING.md',
    title: 'M6 independent integration QA and owner review wiring record',
    kind: 'proposed-wiring-record',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'packages/site-spec/src/ws23-verify/README.md',
    title: 'WS23 M2/M4 acceptance, boundaries and rollback plan',
    kind: 'contract-readme',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'packages/site-spec/src/ws24-security/ADR.md',
    title: 'ADR-WS24-001 private native static review scope',
    kind: 'contract-adr',
    existsInThisSlice: false
  }),
  Object.freeze({
    path: 'packages/site-spec/src/ws22-independent/README.md',
    title: 'WS22 independent review and recorded performance evidence',
    kind: 'evidence-readme',
    existsInThisSlice: false
  })
]);

export function buildWs31OwnerReviewRegistry() {
  const defaultModuleIds = DEFAULT_MODULE_REGISTRY.list().map(entry => entry.id).sort();
  const industryPresets = WS18_INDUSTRY_PRESETS.map(preset => ({
    id: preset.id,
    label: preset.label,
    layout: preset.layout,
    shell: [...preset.shell],
    primaryCtaModule: preset.primaryCtaModule,
    origin: preset.origin,
    fixturePath: 'packages/site-spec/src/ws18-industry/' + preset.fixture
  }));
  const verticalPresetExpectations = WS29_VERTICAL_PRESETS.map(preset => ({
    id: preset.id,
    label: preset.label,
    layout: preset.layout,
    preset: preset.preset,
    colorMode: preset.colorMode,
    density: preset.density,
    pageCount: preset.pageCount,
    routePaths: [...preset.routePaths],
    fixture: preset.fixture
  }));
  const routeFixtures = WS29_ROUTE_FIXTURES.map(fixture => ({
    id: fixture.id,
    layout: fixture.layout,
    preset: fixture.preset,
    colorMode: fixture.colorMode,
    density: fixture.density,
    pageCount: fixture.pageCount,
    fileCount: fixture.fileCount,
    routes: [...fixture.routes],
    fixture: fixture.fixture
  }));
  const catalog = {
    ws17RegistryId: WS17_REGISTRY_ID,
    registryId: WS17_REGISTRY_ID,
    variantCount: WS17_VARIANT_IDS.length,
    familyCount: WS17_FAMILY_IDS.length,
    variantIds: [...WS17_VARIANT_IDS],
    familyIds: [...WS17_FAMILY_IDS],
    defaultRegistryCount: defaultModuleIds.length,
    defaultModuleIds,
    industryPresets,
    verticalPresetExpectations,
    routeFixtures,
    pageTypes: [...WS19_PAGE_TYPES],
    routePatterns: WS19_ROUTE_PATTERNS,
    deviceWidths: WS20_DEVICE_WIDTHS.map(entry => ({ ...entry })),
    breakpoints: { ...WS20_BREAKPOINTS },
    previewLimits: { ...WS20_LIMITS }
  };
  const contracts = {
    approvedScope: WS31_APPROVED_SCOPE,
    m5ApprovedScopes: { ws25: WS25_APPROVED_SCOPE, ws27: WS27_APPROVED_SCOPE },
    recordedM4: {
      handoffDigest: WS23_M4_ACCEPTED_BASELINE.handoffDigest,
      catalogRevision: WS23_M4_ACCEPTED_BASELINE.catalogRevision,
      ownerApprovalRecorded: false
    },
    nativeAdapterDefault: { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG },
    contactDefault: { ...WS28_DEFAULT_CONFIG },
    contactSupportedProviders: [...WS28_SUPPORTED_PROVIDERS],
    contactProviderIds: Object.keys(WS28_PROVIDERS),
    optionalAiPolicy: {
      optional: WS25_AI_POLICY.optional,
      optInOption: WS25_AI_POLICY.optInOption,
      manualWorksWithoutAi: WS25_AI_POLICY.manualWorksWithoutAi
    },
    ws27ConsentPolicy: { ...WS27_CONSENT_POLICY },
    ws27SourceFileCount: WS27_SOURCE_PATHS.length,
    ws27ReproducibleCommands: [...WS27_REPRODUCIBLE_COMMANDS],
    ws27RollbackVerificationCommands: [...WS23_ROLLBACK_PLAN.verificationCommands],
    performanceEvidence: {
      targets: {
        tool: WS22_PERFORMANCE_TARGETS.tool,
        lighthousePerformanceMin: WS22_PERFORMANCE_TARGETS.lighthousePerformanceMin,
        lcpMsMax: WS22_PERFORMANCE_TARGETS.lcpMsMax,
        clsMax: WS22_PERFORMANCE_TARGETS.clsMax,
        formFactor: WS22_PERFORMANCE_TARGETS.formFactor
      },
      representativePageIds: [...WS22_PERFORMANCE_TARGETS.representativePageIds],
      landingPages: WS22_REPRESENTATIVE_LANDING_PAGES.map(entry => ({ ...entry })),
      conditionsPolicy: { ...WS22_PERFORMANCE_CONDITIONS_POLICY },
      scope: 'Recorded M4 loopback evidence on bundled demos only; not production hosting or independent acceptance.'
    }
  };
  return freezeDeep({
    schema: WS31_REGISTRY_SCHEMA,
    version: WS31_REGISTRY_VERSION,
    notice: WS31_NOTICE,
    catalog,
    streams: WS31_STREAM_POSTURE.map(entry => ({
      milestone: entry.milestone,
      streams: [...entry.streams],
      status: entry.status,
      productionWired: entry.productionWired,
      notes: entry.notes
    })),
    cli: WS31_CLI_ENTRY_POINTS.map(entry => ({ ...entry })),
    docs: WS31_DOC_ENTRY_POINTS.map(entry => ({ ...entry })),
    deliverables: WS31_DELIVERABLES.map(entry => ({ ...entry })),
    contracts,
    releaseMatrix: {
      path: 'distribution/release-matrix.json',
      readOnly: true,
      changedByWs31: false
    },
    productionWired: false,
    ownerAcceptanceRecorded: false
  });
}
